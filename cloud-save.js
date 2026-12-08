/* A recovery code is a bearer secret. Only its hash is used as a document ID. */
(() => {
  const game = document.currentScript.dataset.game;
  const cactus = game === 'cactus-factory';
  if (!cactus && TEST_ALL_CHARACTERS) return;
  const saveKey = cactus ? STORAGE : KUKU_SAVE_KEY;
  const metaKey = saveKey + '-cloud-v1';
  const dialog = document.getElementById('cloudDialog');
  const status = dialog.querySelector('[role=status]');
  const output = dialog.querySelector('output');
  const input = dialog.querySelector('input');
  const encoder = new TextEncoder();
  let clientPromise, timer, busy = false, retry = 5000;

  const hex = bytes => Array.from(bytes, x => x.toString(16).padStart(2, '0')).join('');
  const digest = async text => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text))));
  const metadata = () => JSON.parse(localStorage.getItem(metaKey) || 'null');
  const persist = data => localStorage.setItem(metaKey, JSON.stringify(data));
  const snapshot = () => localStorage.getItem(saveKey) || JSON.stringify(state);
  const lock = (key, fn) => navigator.locks ? navigator.locks.request(key, fn) : fn();

  function client() {
    if (!clientPromise) clientPromise = Promise.all(['app', 'auth', 'firestore'].map(name =>
      import('https://www.gstatic.com/firebasejs/12.18.0/firebase-' + name + '.js')
    )).then(async ([apps, auths, db]) => {
      const app = apps.getApps().find(item => item.name === game + '-save') || apps.initializeApp({
        projectId: 'castor-kanji-quest-8def2', apiKey: 'AIzaSyC_pFjqjfzpxexW9t4swhaNJoXZOlDeDbc',
        appId: '1:314149178071:web:17ff623bf02b5f59babe92'
      }, game + '-save');
      const auth = auths.getAuth(app);
      await auth.authStateReady();
      if (!auth.currentUser) await auths.signInAnonymously(auth);
      return {db, store: db.getFirestore(app)};
    }).catch(err => { clientPromise = null; throw err; });
    return clientPromise;
  }

  async function address(code) {
    const {db, store} = await client();
    const id = await digest(game + '/' + code);
    const bytes = Uint8Array.from(code.match(/../g), pair => parseInt(pair, 16));
    const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
    return {db, store, ref: db.doc(store, 'kairiGameSaves', id), key};
  }

  function showCode(meta) {
    output.textContent = meta?.base ? meta.code.toUpperCase().match(/.{4}/g).join('-') : '';
  }

  // Only offer recovery on the title screen, never over a question or a reward.
  const title = document.getElementById('titleScreen');
  const noticeKey = metaKey + '-notice-seen';
  const openingSave = JSON.parse(localStorage.getItem(saveKey) || 'null');
  const returningPlayer = openingSave && !metadata() && (cactus
    ? openingSave.harvested > 0 || openingSave.tutorialStep && openingSave.tutorialStep !== 'harvest'
    : openingSave.points > 0 || Object.keys(openingSave.practice || {}).length > 0 ||
      Object.keys(openingSave.clears || {}).length > 0 || openingSave.owned?.length > 0);

  function offerRecovery(saved, meta) {
    if (!meta?.base || localStorage.getItem(noticeKey) || document.hidden || title.hidden) return;
    if (!meta.returningPlayer && !(cactus ? saved.harvested > 0 : saved.owned?.length > 0)) return;
    if (dialog.open) {
      localStorage.setItem(noticeKey, '1');
      return;
    }
    const notice = document.createElement('dialog');
    notice.setAttribute('aria-label', 'ふくげんコードのおしらせ');
    notice.style.cssText = 'max-width:min(85vw,24rem);padding:1rem;border-radius:12px;color:#403322;background:#fffcf3';
    notice.innerHTML = '<p>つづきから遊べるように、ふくげんコードをスクショしておこう。</p><button type="button">コードを見る</button> <button type="button">あとで</button>';
    const [view, later] = notice.querySelectorAll('button');
    notice.addEventListener('close', () => notice.remove(), {once:true});
    view.onclick = () => { notice.close(); document.getElementById('openCloudSave').click(); };
    later.onclick = () => notice.close();
    document.body.append(notice);
    notice.showModal();
    localStorage.setItem(noticeKey, '1');
  }

  function schedule(delay = 1000) {
    clearTimeout(timer);
    timer = setTimeout(sync, delay);
  }

  async function sync() {
    if (busy) { schedule(); return; }
    busy = true;
    try {
      await lock(metaKey, async () => {
        let meta = metadata();
        if (!meta) {
          meta = {code: hex(crypto.getRandomValues(new Uint8Array(16))), base: null, returningPlayer: Boolean(returningPlayer)};
          persist(meta);
        }
        showCode(meta);
        const raw = snapshot();
        const hash = await digest(raw);
        if (hash !== meta.base) {
          const {db, store, ref, key} = await address(meta.code);
          const iv = crypto.getRandomValues(new Uint8Array(12));
          const encrypted = await crypto.subtle.encrypt({name:'AES-GCM', iv}, key, encoder.encode(raw));
          await db.runTransaction(store, async tx => {
            const record = await tx.get(ref);
            const remote = record.exists() ? record.data().hash : null;
            if (remote === hash) return;
            if (remote !== meta.base) throw Error('save-conflict');
            tx.set(ref, {hash, iv:db.Bytes.fromUint8Array(iv), data:db.Bytes.fromUint8Array(new Uint8Array(encrypted))});
          });
          if (metadata()?.code !== meta.code) return;
          persist({...meta, base:hash});
          if (snapshot() !== raw) schedule();
        }
        showCode(metadata());
        status.textContent = 'この端末の進みぐあいを保存しました。';
        offerRecovery(JSON.parse(raw), metadata());
        retry = 5000;
      });
    } catch (error) {
      if (error.message === 'save-conflict') {
        status.textContent = 'ほかの端末の記録があります。その記録で続けるには、このコードで復元してください。';
      } else {
        status.textContent = 'クラウド保存は未確認です。通信できるときに再試行します。';
        schedule(retry);
        retry = Math.min(120000, retry * 2);
      }
    } finally { busy = false; }
  }

  async function restore() {
    const code = input.value.normalize('NFKC').replace(/[\s-]/g, '').toLowerCase();
    if (!/^[a-f0-9]{32}$/.test(code)) { status.textContent = 'このゲームの復元コードをすべて入力してください。'; return; }
    const button = dialog.querySelector('[data-restore]');
    button.disabled = true;
    try {
      await lock(metaKey, async () => {
        const {db, ref, key} = await address(code);
        const record = await db.getDocFromServer(ref);
        if (!record.exists()) throw Error();
        const {iv, data, hash} = record.data();
        const plain = await crypto.subtle.decrypt({name:'AES-GCM', iv:iv.toUint8Array()}, key, data.toUint8Array());
        const raw = new TextDecoder().decode(plain);
        if (await digest(raw) !== hash) throw Error();
        const saved = JSON.parse(raw);
        if (cactus) {
          if (!Array.isArray(saved.pots) || saved.pots.length !== POT_COUNT ||
              !saved.pots.every(p => p && typeof p === 'object') || !Number.isFinite(saved.coins)) throw Error();
        } else { KukuBackup.validate(KukuBackup.pack(saved), species.length); }
        const summary = cactus ? '収穫 ' + saved.harvested + ' 回' : 'なかま ' + saved.owned.length + ' 体';
        if (!confirm(summary + ' の記録で、この端末の進みぐあいを置きかえますか？')) return;
        await lock(saveKey, () => {
          const prior = localStorage.getItem(saveKey);
          localStorage.setItem(saveKey, raw);
          try { persist({code, base:hash}); }
          catch (error) {
            if (prior === null) localStorage.removeItem(saveKey); else localStorage.setItem(saveKey, prior);
            throw error;
          }
          if (cactus) syncSavedState(); else syncKukuSave();
          try { localStorage.setItem(noticeKey, '1'); } catch {}
          location.reload();
        });
      });
    } catch { status.textContent = '復元できませんでした。通信と、このゲームのコードを確認してください。'; }
    finally { button.disabled = false; }
  }

  document.getElementById('openCloudSave').onclick = () => {
    dialog.showModal();
    if (metadata()?.base) localStorage.setItem(noticeKey, '1');
    showCode(metadata());
    schedule(0);
  };
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  dialog.querySelector('[data-restore]').onclick = restore;
  document.addEventListener('kairi-save', () => schedule());
  window.addEventListener('online', () => schedule(0));
  window.addEventListener('storage', event => { if (event.key === saveKey) schedule(); });
  new MutationObserver(() => { if (!title.hidden) schedule(0); }).observe(title, {attributes:true, attributeFilter:['hidden']});
  document.addEventListener('visibilitychange', () => { if (document.hidden) sync(); else schedule(0); });
  schedule(0);
})();

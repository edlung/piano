import { register, login, logout, getStoredUser, isAuthenticated } from "../auth-client.js";
import { listProjects, saveProject, updateProject, loadProject, buildProjectSnapshot, createProjectDocumentId } from "../project-store.js";
import { loadHistory, mergeHistory } from "../practice-history.js";
import { pins } from "./offline.js";
import { node, action } from "./elements.js";

function owner() {
  return isAuthenticated() ? getStoredUser()?.user_id : null;
}

function credentials(panel, done, message) {
  const form = /** @type {HTMLFormElement} */ (node("form",panel,"","accountForm"));
  function field(placeholder, type, autocomplete) {
    const input = /** @type {HTMLInputElement} */ (node("input",form));
    input.type = type;
    input.required = true;
    input.placeholder = placeholder;
    input.setAttribute("aria-label",placeholder);
    input.setAttribute("autocomplete",autocomplete);
    input.maxLength = 64;
    return input;
  }
  const name = field("Имя пользователя","text","username");
  const pass = field("Пароль","password","current-password");
  const enter = action(form,"Войти",()=>form.requestSubmit(),"primaryButton");
  const signup = action(form,"Создать профиль",()=>authorise(true));
  async function authorise(fresh) {
    if (!form.reportValidity()) return;
    if (!name.value.trim() || (fresh && pass.value.length < 10)) {
      message.textContent = "Укажите имя и пароль не короче 10 символов.";
      return;
    }
    enter.disabled = signup.disabled = true;
    try {
      if (fresh) await register(name.value.trim(),pass.value);
      await login(name.value.trim(),pass.value);
      pass.value = "";
      done();
    } catch (err) {
      message.textContent = err.message.includes("already") ? "Это имя занято." :
        err.message.includes("Слишком") ? err.message : "Не удалось войти. Проверьте имя, пароль и соединение.";
    } finally { enter.disabled = signup.disabled = false; }
  }
  form.onsubmit = e=>{ e.preventDefault(); authorise(false); };
}

export function createLibrary(app) {
  const {doc,drafts,practice,notify} = app;
  let link = null, syncing = false, queued = false, conflict = false;
  let timer = 0;
  function cancelTimer() {
    clearTimeout(timer);
    timer=0;
  }

  function snapshot() {
    const project = buildProjectSnapshot({...doc.snapshotFields(),progress:practice.progress});
    project.song.tracks ??= [];
    project.provenance.lesson = {
      position:drafts.position(),
      sessions:loadHistory(localStorage).filter(s=>s.documentId===doc.documentId).slice(-24),
    };
    return project;
  }
  function linked() {
    return link && link.owner===owner() && link.song===doc.song;
  }
  function unbind() {
    link=null;
    conflict=false;
    queued=false;
    cancelTimer();
  }
  async function save(copy=false,quiet=false) {
    if (!owner() || !doc.song || (quiet && (!linked() || conflict))) return;
    if (syncing) { queued=true; return; }
    cancelTimer();
    syncing=true;
    const prior = !copy && linked() ? link : null;
    const song = doc.song, user = owner();
    try {
      const data = snapshot();
      // The server accepts strictly increasing revisions. Advance by exactly
      // one from the version this tab read, never from a shared local cache.
      data.revision = prior ? prior.revision+1 : 1;
      if (copy) data.documentId = createProjectDocumentId();
      else if (prior) data.documentId = prior.documentId;
      const result = prior ? await updateProject(prior.id,data) : await saveProject(data);
      if (!result.ok || !result.id) throw Error("Не удалось записать проект");
      if (user===owner() && song===doc.song && (!prior || prior===link)) {
        link = {owner:user,id:result.id,documentId:data.documentId,song,revision:data.revision};
        conflict=false;
        if (!quiet) notify("Пьеса сохранена на Mac mini");
      }
    } catch (error) {
      if (song!==doc.song || user!==owner() || (prior && link!==prior)) return;
      if (error.status===409) {
        conflict=true;
        notify("Есть более новая версия. В «Моих пьесах» можно сохранить отдельную копию.",{type:"error"});
      } else {
        notify("Нет записи на Mac mini. Черновик доступен на устройстве. Повторите синхронизацию.",{type:"error"});
      }
    } finally {
      syncing=false;
      if (queued) { queued=false; schedule(); }
    }
  }
  function schedule() {
    if (!linked() || conflict) return;
    clearTimeout(timer);
    timer=window.setTimeout(()=>{timer=0; save(false,true);},1100);
  }
  window.addEventListener("online", schedule);
  document.addEventListener("visibilitychange",()=>{
    if (document.hidden && (timer || app.state.playing)) save(false,true);
  });

  async function resume(project,remote) {
    if (!project?.song || !await drafts.allowChange()) return;
    const lesson = project.provenance?.lesson;
    const pos = lesson?.position ?? {beat:0,mode:"demo",tempo:100,hand:"both",chunk:"__full__"};
    const provenance = {...project.provenance};
    delete provenance.lesson;
    const payload = {...project,provenance};
    const id = drafts.newId("shelf-" + (project.id || project.documentId));
    // Each open keeps its own base version. A conflict cannot overwrite a different tab.
    unbind();
    await drafts.restore(id,{project:payload,position:pos,dirty:false},app.seekToBeat,app.selectBarRange);
    const rows = lesson?.sessions;
    if (Array.isArray(rows)) {
      mergeHistory(localStorage,rows.filter(row=>row?.title===doc.song.title).map(row=>({...row,documentId:doc.documentId})));
      app.renderHistoryUi();
    }
    await app.recent.remember({id,kind:"project",title:doc.song.title,payload:JSON.stringify(payload)});
    await drafts.snapshot();
    if (remote) link={owner:owner(),id:project.id,documentId:project.documentId,song:doc.song,revision:project.revision};
    app.updateUi();
    app.close();
  }

  async function render(panel) {
    const refresh = ()=>{ if (panel.isConnected) app.open("shelf"); };
    const message = node("p",panel,"","notice");
    message.setAttribute("role","status");
    const local = node("section",panel,"","studioBlock");
    node("h3",local,"На этом устройстве");
    node("p",local,"Закрепите копию с нотами и позицией. Обновите её после правок. Офлайн-запуск доступен на рабочем сайте.");
    const pin = action(local,"Закрепить текущую офлайн",async()=>{
      try {
        const data = snapshot();
        await pins.keep({id:data.documentId,project:data});
        refresh();
      } catch { message.textContent="Не хватило места для локальной копии."; }
    });
    pin.disabled=!doc.song;
    const saved = node("div",local,"","scoreRows");
    const cloud = node("section",panel,"","studioBlock");
    node("h3",cloud,"Личная библиотека на Mac mini");
    node("p",cloud,"Войдите с тем же профилем на другом устройстве. Открытые из библиотеки пьесы синхронизируются после паузы, попытки и правок, пока вкладка открыта. Передаются ноты, позиция и до 24 занятий этой пьесы. Исходное аудио остаётся отдельно.");
    const account = owner();
    if (!account) credentials(cloud,refresh,message);
    else {
      const row = node("div",cloud,"","studioLine");
      node("strong",row,getStoredUser()?.username);
      action(row,"Выйти",()=>{ unbind(); logout(); refresh(); });
      if (linked() && conflict) node("p",cloud,"Конфликт версий. Сохраните свои правки как копию или откройте серверную версию.","notice");
      const copy = !!(linked() && conflict);
      const send = action(cloud,copy ? "Сохранить отдельную копию" : linked() ? "Синхронизировать сейчас" : "Добавить текущую пьесу",async()=>{
        send.disabled=true;
        await save(copy);
        refresh();
      },"primaryButton");
      send.disabled=!doc.song;
      if (linked()) action(cloud,"Отключить автозапись",()=>{unbind(); refresh();});
      const list = node("div",cloud,"","scoreRows");
      listProjects().then(rows=>{
        if (owner()!==account) return;
        for (const item of rows) {
          action(list,item.title+"  ·  "+new Date(item.savedAt).toLocaleString("ru-RU"),async()=>{
            try {
              const project=await loadProject(item.id);
              if (owner()===account && panel.isConnected) await resume(project,true);
            } catch {message.textContent="Пьеса недоступна. Проверьте соединение.";}
          });
        }
        if (!rows.length) node("p",list,"Здесь пока нет сохранённых пьес.");
      }).catch(()=>{
        if (!owner()) refresh();
        else message.textContent="Mac mini недоступен. Можно открыть закреплённую копию.";
      });
    }
    try {
      for (const row of await pins.list()) {
        const line = node("div",saved,"","studioLine");
        action(line,row.project.song.title,()=>resume(row.project,false));
        action(line,"Открепить",async()=>{ await pins.forget(row.id); refresh(); });
      }
    } catch { message.textContent="В этом браузере локальные копии недоступны."; }
  }
  return {render,schedule,unbind};
}

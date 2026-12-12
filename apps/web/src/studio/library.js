import { createSync } from "./sync.js";
import { shelfSessions } from "./lesson-path.js";
import { register, login, logout, getStoredUser, isAuthenticated } from "../auth-client.js";
import { listProjects, saveProject, loadProject, buildProjectSnapshot, createProjectDocumentId } from "../project-store.js";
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
  const sync=createSync({app,owner,snapshot});
  const {linked,detach:unbind,schedule}=sync;
  function snapshot(adding=false) {
    const project = buildProjectSnapshot({...doc.snapshotFields(),progress:practice.progress});
    project.song.tracks ??= [];
    const rows=loadHistory(localStorage);
    project.provenance.lesson = {
      position:drafts.position(),
      study:app.checkpoints.snapshot(rows,adding),
      sessions:shelfSessions(doc,rows).map(row=>({...row,localRecent:undefined})),
    };
    return project;
  }
  async function save(copy=false) {
    const user=owner(),song=doc.song;
    if(!user || !song) return;
    try {
      const prior=linked();
      if(prior && !copy) {
        if(await schedule(true)) notify("Пьеса сохранена на Mac mini");
        return;
      }
      drafts.started();
      await drafts.snapshot();
      const data=snapshot(!prior);
      data.revision=1;
      if(copy) data.documentId=createProjectDocumentId();
      const result=await saveProject(data);
      if(!result.ok || !result.id) throw Error();
      if(user!==owner() || song!==doc.song) return;
      if(copy && prior) await sync.discard(prior.writer);
      sync.bind(result.id,data.documentId,1);
      notify("Пьеса сохранена на Mac mini");
    } catch {
      notify("Не удалось сохранить на Mac mini. Черновик остался на устройстве.",{type:"error"});
    }
  }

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
      mergeHistory(localStorage,rows.filter(row=>row?.title===doc.song.title).map(row=>({...row,documentId:doc.documentId,localRecent:id})));
      app.renderHistoryUi();
    }
    app.checkpoints.merge(lesson?.study);
    await app.recent.remember({id,kind:"project",title:doc.song.title,payload:JSON.stringify(payload)});
    await drafts.snapshot();
    if (remote) sync.bind(project.id,project.documentId,project.revision);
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
    node("p",cloud,"Войдите с тем же профилем на другом устройстве. Открытые из библиотеки пьесы синхронизируются после паузы, попытки и правок, пока вкладка открыта. После перезапуска отправка возобновится автоматически. Передаются ноты, позиция, карта тактов, этапы тренировок и до 24 записей дневника. Исходное аудио и дубли остаются отдельно.");
    const account = owner();
    if (!account) credentials(cloud,()=>{sync.restore(app.state.currentRecentId);sync.flush();refresh();},message);
    else {
      const row = node("div",cloud,"","studioLine");
      node("strong",row,getStoredUser()?.username);
      action(row,"Выйти",()=>{ unbind(); logout(); refresh(); });
      if (linked()?.conflict) node("p",cloud,"Конфликт версий. Сохраните свои правки как копию или откройте серверную версию.","notice");
      const copy = !!(linked()?.conflict);
      const send = action(cloud,copy ? "Сохранить отдельную копию" : linked() ? "Синхронизировать сейчас" : "Добавить текущую пьесу",async()=>{
        send.disabled=true;
        await save(copy);
        refresh();
      },"primaryButton");
      send.disabled=!doc.song;
      if (linked()) action(cloud,"Отключить автозапись",async()=>{await sync.disconnect(); refresh();});
      const pending=node("div",cloud,"","scoreRows");
      sync.list().then(rows=>{
        if(!rows.length || owner()!==account) return;
        node("small",pending,"В очереди на этом устройстве · "+rows.length);
        for(const row of rows) if(row.paused || (row.conflict && row.id!==linked()?.writer)) {
          action(pending,"Сохранить копию · "+row.data.song.title,async()=>{
            if(owner()!==account) return;
            try {
              const result=await saveProject({...row.data,documentId:createProjectDocumentId(),revision:1});
              if(!result.ok) throw Error();
              await sync.discard(row.id);
              refresh();
            } catch {message.textContent="Копия осталась в очереди.";}
          });
        }
      }).catch(()=>{message.textContent="Очередь синхронизации недоступна.";});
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
  return {render,schedule,unbind,restore:sync.restore,flush:sync.flush};
}

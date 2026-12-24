import {conflictListen} from "./conflict-listen.js";
import {diaryStatus,watchDiary,syncDiary} from "./diary.js";
import {icon} from "../motion/icons.js";
import { createSync } from "./sync.js";
import { createDeposit } from "./deposit.js";
import { pieceMidi,shelfList } from "./shelf-list.js";
import { safeFileName } from "../piano-utils.js";
import { shelfSessions } from "./lesson-path.js";
import { register, login, logout, getStoredUser, isAuthenticated, expiredOwner } from "../auth-client.js";
import { listProjects, saveProject, loadProject, deleteProject, buildProjectSnapshot, createProjectDocumentId } from "../project-store.js";
import { guestHistory,loadHistory, mergeHistory } from "../practice-history.js";
import {pinKey,pins} from "./offline.js";
import {scope} from "./import-cache.js";
import {scoreBadge} from "./home.js";
import {overview,fetchOverview,importGuest,keep,makeJournal} from "./journal.js";
import { node, action } from "./elements.js";

function label(section,text,glyph) {
  const heading=node("h3",section,text);
  const sign=node("span",heading,"","onlyMotion");
  sign.innerHTML=icon(glyph);
  heading.prepend(sign);
}

function owner() {
  return isAuthenticated() ? getStoredUser()?.user_id : null;
}

function credentials(panel, done, message) {
  const form = /** @type {HTMLFormElement} */ (node("form",panel,"","accountForm"));
  function field(placeholder, type, autocomplete) {
    const label=node("label",form,placeholder);
    const input = /** @type {HTMLInputElement} */ (node("input",label));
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
  const deposit=createDeposit({app,owner,sync,snapshot,openRemote:id=>openRemote(id)});
  function snapshot(adding=false) {
    const project = buildProjectSnapshot({...doc.snapshotFields(),progress:practice.progress});
    project.song.tracks ??= [];
    const rows=loadHistory(localStorage);
    const study=app.checkpoints.snapshot(rows,adding);
    project.provenance.lesson = {
      position:drafts.position(),
      study,journal:makeJournal(app,rows,study),
      sessions:shelfSessions(doc,rows).map(row=>({...row,localRecent:undefined})),
    };
    return project;
  }
  async function save(copy=false,transfer=false) {
    const user=owner(),song=doc.song;
    if(!user || !song) return;
    try {
      const prior=linked();
      if(transfer) {
        importGuest(doc.documentId);
        const rows=mergeHistory(localStorage,guestHistory(localStorage).filter(r=>r.documentId===doc.documentId));
        app.checkpoints.snapshot(rows,true);
        void syncDiary();
        app.renderHistoryUi();
      }
      if(prior && !copy) {
        if(await schedule(true)) notify("Пьеса сохранена на Mac mini");
        return;
      }
      drafts.started();
      const adopted=drafts.adoptProfile();
      const stored=await drafts.snapshot();
      if(user!==owner() || song!==doc.song) return;
      const data=snapshot(transfer && !prior);
      if(adopted&&stored){
        const payload=JSON.stringify({...data,provenance:{...data.provenance,lesson:undefined}});
        await app.recent.remember({id:adopted,kind:"project",title:song.title,payload}).catch(()=>{});
        if(user!==owner()||song!==doc.song)return;
      }
      data.revision=1;
      if(copy) data.documentId=createProjectDocumentId();
      const result=await saveProject(data);
      if(!result.ok || !result.id) throw Error();
      if(user!==owner() || song!==doc.song) return;
      if(copy && prior) await sync.discard(prior.writer);
      sync.bind(result.id,data.documentId,1);
      notify(stored?"Пьеса сохранена на Mac mini":"Пьеса сохранена на Mac mini. Для локальной копии освободите место.");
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
    const opened = doc.song, source = doc.documentId;
    const rows = lesson?.sessions;
    if (Array.isArray(rows)) {
      mergeHistory(localStorage,rows.filter(row=>row?.title===doc.song.title).map(row=>({...row,documentId:doc.documentId,localRecent:id})));
      app.renderHistoryUi();
    }
    app.checkpoints.merge(lesson?.study);
    keep(doc.documentId,lesson?.journal);
    await app.recent.remember({id,kind:"project",title:doc.song.title,payload:JSON.stringify(payload)});
    await drafts.snapshot();
    if (remote) {
      const link=/** @type {const} */([project.id,project.documentId,project.revision,Date.parse(project.savedAt)||Date.now()]);
      if (doc.song===opened) sync.bind(...link);
      // Another piece opened meanwhile must not be sent over this one.
      else sync.record({local:id,source,id:link[0],documentId:link[1],revision:link[2],confirmed:link[3]});
    }
    app.updateUi();
    app.close();
    if(payload.provenance?.piano17?.format===1)app.open("arrange");
    return true;
  }

  async function openRemote(id) {
    const user=owner();
    try {
      const project=await loadProject(id);
      if(owner()===user) await resume(project,true);
    } catch {notify("Пьеса недоступна. Проверьте соединение с Mac mini.",{type:"error"});}
  }

  /** Pieces from before signing in: they move only when asked to. */
  async function renderGuests(parent,shelf,refresh) {
    const rows=await deposit.guests(shelf);
    if(!rows.length || !parent.isConnected) return;
    node("small",parent,"На этом устройстве есть пьесы, открытые без входа. С ними перейдут правки и прогресс, а здесь останутся их копии.");
    const carry=action(parent,"Перенести в библиотеку · "+rows.length,async()=>{
      carry.disabled=true;
      try {
        await deposit.carry(rows);
        notify("Пьесы теперь в библиотеке на Mac mini.");
      } catch {notify("Перенесены не все пьесы. Проверьте соединение и повторите.",{type:"error"});}
      refresh();
    });
  }

  async function removeRemote(item) {
    app.elements.confirmDialogOk.textContent="Удалить из библиотеки";
    app.elements.confirmDialogCancel.textContent="Отмена";
    if(!await app.confirm("Удалить «"+item.title+"» из библиотеки?",
      "Пьеса исчезнет из библиотеки на всех устройствах, вместе с сохранёнными там правками. Копии в недавних пьесах останутся.")) return false;
    await deleteProject(item.id);
    await sync.forget(item.id);
    return true;
  }

  async function render(panel) {
    const refresh = ()=>{ if (panel.isConnected) app.open("shelf"); };
    const message = node("p",panel,"","notice");
    message.setAttribute("role","status");
    const local = node("section",panel,"","studioBlock libraryLocal");
    label(local,"На этом устройстве","folder");
    node("p",local,"Копия из библиотеки обновляется после синхронизации. Локальную копию можно закрепить повторно.");
    const badge=node("strong",local,"","syncBadge");
    badge.setAttribute("role","status");
    app.disposeWithPanel(sync.watch(text=>{badge.textContent=text;}));
    const pin = action(local,"Закрепить текущую офлайн",async()=>{
      try {
        const data = snapshot();
        const link=linked();
        if(link){data.documentId=link.documentId;data.revision=link.revision;}
        await pins.keep({id:pinKey(doc.documentId),owner:scope(),remote:link?.id,local:link?.local,
          dirty:!!(link?.sending || link?.conflict || link?.rejected || link?.failed),project:{...data,id:link?.id}});
        refresh();
      } catch { message.textContent="Не хватило места для локальной копии."; }
    });
    pin.disabled=!doc.song;
    action(local,"Репертуар и цели",()=>app.open("repertoire"));
    const saved = node("div",local,"","scoreRows");
    const cloud = node("section",panel,"","studioBlock libraryAccount");
    label(cloud,"Личная библиотека на Mac mini","lock");
    const help=node("details",cloud,"","syncHelp");
    node("summary",help,"Что синхронизируется");
    node("p",help,"Войдите с тем же профилем на другом устройстве. Открытые из библиотеки пьесы синхронизируются после паузы, попытки и правок, пока вкладка открыта. После перезапуска отправка возобновится автоматически. С пьесой передаются ноты, карта тактов, программы и 24 последних разбора. В дневнике аккаунта хранятся итоги за 32 дня и текущий блок занятия. Имена несохранённых файлов не передаются. Исходное аудио хранится отдельно. Для переноса исполнения выберите «Передать дубль в библиотеку».");
    const account = owner();
    if(!account)panel.insertBefore(cloud,local);
    if (!account && expiredOwner()) {
      node("p",cloud,"Срок входа истёк. Изменения ждут отправки в прежний профиль.","notice");
      action(cloud,"Выйти из профиля",async()=>{
        if(!await drafts.allowChange())return;
        unbind();logout();app.loadExample("clair",false);app.renderHistoryUi();refresh();
      });
    }
    const previous=expiredOwner();
    if (!account) credentials(cloud,()=>{
      if(previous && previous!==owner()){unbind();app.loadExample("clair",false);}
      app.renderHistoryUi();sync.restore(app.state.currentRecentId);sync.flush();refresh();
    },message);
    else {
      const status=node("small",cloud,"","diaryStatus");
      watchDiary(app,()=>{status.textContent=diaryStatus();});
      action(cloud,"Обновить дневник",()=>syncDiary());
      const info=fetchOverview().catch(()=>overview());
      const row = node("div",cloud,"","studioLine whoami");
      node("strong",row,getStoredUser()?.username);
      action(row,"Выйти",async()=>{
        if(!await drafts.allowChange())return;
        unbind();logout();app.state.lastResult=null;app.hideResultCard();
        app.loadExample("clair",false);app.renderHistoryUi();refresh();
      });
      if(linked()?.conflict) node("p",cloud,"Конфликт версий. "+(linked().detail||"Можно сохранить отдельную копию."),"notice");
      let transfer;
      const guest=guestHistory(localStorage).filter(r=>r.documentId===doc.documentId);
      let transferred=false;
      try {transferred=!!localStorage.getItem("piano:guest-import:"+doc.documentId);} catch {transferred=true;}
      const weeks=app.checkpoints.guestWeek();
      if((guest.length || weeks) && (!linked() || !transferred)) {
        const label=node("label",cloud,"","carryHistory");
        transfer=/** @type {HTMLInputElement} */(node("input",label));
        transfer.type="checkbox";
        transfer.checked=false;
        const items=guest.length?"локальные попытки этой пьесы ("+guest.length+"), этапы"+(weeks?" и недельные программы":""):
          "локальную программу этой пьесы и историю недель";
        node("span",label,"Добавить в профиль "+items);
      }
      const copy = !!(linked()?.conflict);
      if(copy)conflictListen(cloud,app,linked().id);
      const send = action(cloud,copy ? "Сохранить отдельную копию" : linked() ? "Синхронизировать сейчас" : "Добавить текущую пьесу",async()=>{
        send.disabled=true;
        // The piece may be on its way by itself: the second copy would be a double.
        void deposit.flush();
        await deposit.turn(()=>save(copy,!!transfer?.checked));
        if(linked() && transfer?.checked) {
          try {localStorage.setItem("piano:guest-import:"+doc.documentId,"1");} catch { /* private tab */ }
        }
        refresh();
      },"primaryButton");
      send.disabled=!doc.song;
      if(!copy) app.disposeWithPanel(sync.watch(()=>{if(linked()) send.textContent="Синхронизировать сейчас";}));
      if (linked()) action(cloud,"Отключить автозапись",async()=>{await sync.disconnect(); refresh();});
      const pending=node("div",cloud,"","scoreRows");
      sync.list().then(rows=>{
        if(!rows.length || owner()!==account) return;
        node("small",pending,"В очереди на этом устройстве · "+rows.length);
        if(rows.some(r=>!r.paused && !r.conflict)) action(pending,"Повторить отправку",async()=>{await sync.flush();refresh();});
        for(const row of rows) if(row.paused || (row.conflict && row.id!==linked()?.writer)) {
          if(row.rejected) node("small",pending,"Mac mini отклонил отправку · код "+row.rejected+". Автоповтор приостановлен.");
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
      const self=node("label",cloud,"","carryHistory");
      const automatic=/** @type {HTMLInputElement} */(node("input",self));
      automatic.type="checkbox";
      automatic.checked=deposit.automatic();
      automatic.onchange=()=>deposit.setAutomatic(automatic.checked);
      node("span",self,"Новые пьесы добавлять автоматически");
      const older = node("div",cloud,"","scoreRows");
      const list = shelfList(cloud,{
        midi:async item=>{
          try {app.downloadBlob(pieceMidi(await loadProject(item.id)),safeFileName(item.title)+".mid","audio/midi");}
          catch {message.textContent="MIDI не скачался. Проверьте соединение.";}
        },
        remove:async item=>{
          try {
            const gone=await removeRemote(item);
            if(gone) refresh();
          } catch {message.textContent="Пьеса не удалена. Проверьте соединение.";}
        },
      });
      listProjects().then(rows=>{
        if (owner()!==account) return;
        renderGuests(older,rows,refresh).catch(()=>{});
        for (const item of rows) {
          const entry=list.add(item,async()=>{
            try {
              const project=await loadProject(item.id);
              if (owner()===account && panel.isConnected) await resume(project,true);
            } catch {message.textContent="Пьеса недоступна. Проверьте соединение.";}
          });
          info.then(items=>{
            if(entry.isConnected && owner()===account) scoreBadge(entry,items.find(r=>r.id===item.id)?.journal);
          });
        }
        list.done("Здесь пока нет сохранённых пьес.");
      }).catch(()=>{
        if (!owner()) refresh();
        else message.textContent="Mac mini недоступен. Можно открыть закреплённую копию.";
      });
    }
    try {
      for (const row of await pins.list()) {
        if((row.owner??"local")!==scope()) continue;
        const line = node("div",saved,"","studioLine");
        const entry=action(line,row.project.song.title,()=>resume(row.project,Boolean(row.remote && owner())));
        scoreBadge(entry,row.project.provenance?.lesson?.journal);
        action(line,"Открепить",async()=>{ await pins.forget(row.id); refresh(); });
      }
    } catch { message.textContent="В этом браузере локальные копии недоступны."; }
  }
  return {render,schedule,unbind,resume,linked,watch:sync.watch,restore:sync.restore,offer:deposit.offer,
    flush:()=>{void deposit.flush();return sync.flush();}};
}

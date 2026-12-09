const {app,BrowserWindow,Tray,Menu,nativeImage,dialog,shell,screen}=require('electron');
const {existsSync}=require('node:fs');
const path=require('node:path');
// Keep the existing Electron library and preferences when changing the display name.
const userData=app.getPath('userData');
app.setName('MemoCat');
app.setPath('userData',userData);
let backend=null,mainWin=null,tray=null,quitting=false;
const activeBookmarks=new Map();
const desktopI18n={
  'zh-CN':{
    pickTitle:'选择 AI 对话来源目录',
    menuAbout:'关于 MemoCat',
    menuSettings:'设置…',
    menuServices:'服务',
    menuHide:'隐藏 MemoCat',
    menuHideOthers:'隐藏其他',
    menuUnhide:'全部显示',
    menuQuit:'退出 MemoCat',
    menuEdit:'编辑',
    menuUndo:'撤销',
    menuRedo:'重做',
    menuCut:'剪切',
    menuCopy:'复制',
    menuPaste:'粘贴',
    menuSelectAll:'全选',
    menuView:'视图',
    menuWorkspace:'工作台',
    menuRecall:'记忆召回',
    menuPipeline:'数据管道',
    menuStats:'统计',
    menuViewSettings:'设置',
    menuResetZoom:'实际大小',
    menuZoomIn:'放大',
    menuZoomOut:'缩小',
    menuFullscreen:'进入全屏幕',
    menuWindow:'窗口',
    menuMinimize:'最小化',
    menuZoom:'缩放',
    menuFront:'前置全部窗口',
    menuClose:'关闭窗口',
    trayTooltip:'MemoCat · 本地服务运行中',
    trayOpen:'打开 MemoCat',
    trayAddress:'服务地址：',
    trayBackground:'后台运行（关闭窗口保持服务）',
    trayQuit:'退出 MemoCat',
    startErrTitle:'MemoCat 启动失败',
    startErrPort:'\n默认端口为 3792，请确认未被其他进程占用。'
  },
  en:{
    pickTitle:'Select AI Chat Source Directory',
    menuAbout:'About MemoCat',
    menuSettings:'Settings…',
    menuServices:'Services',
    menuHide:'Hide MemoCat',
    menuHideOthers:'Hide Others',
    menuUnhide:'Show All',
    menuQuit:'Quit MemoCat',
    menuEdit:'Edit',
    menuUndo:'Undo',
    menuRedo:'Redo',
    menuCut:'Cut',
    menuCopy:'Copy',
    menuPaste:'Paste',
    menuSelectAll:'Select All',
    menuView:'View',
    menuWorkspace:'Workspace',
    menuRecall:'Memory Recall',
    menuPipeline:'Pipeline',
    menuStats:'Statistics',
    menuViewSettings:'Settings',
    menuResetZoom:'Actual Size',
    menuZoomIn:'Zoom In',
    menuZoomOut:'Zoom Out',
    menuFullscreen:'Toggle Full Screen',
    menuWindow:'Window',
    menuMinimize:'Minimize',
    menuZoom:'Zoom',
    menuFront:'Bring All to Front',
    menuClose:'Close Window',
    trayTooltip:'MemoCat · Local service running',
    trayOpen:'Open MemoCat',
    trayAddress:'Service: ',
    trayBackground:'Run in Background (keep service on close)',
    trayQuit:'Quit MemoCat',
    startErrTitle:'MemoCat Failed to Start',
    startErrPort:'\nDefault port is 3792. Please ensure it is not in use.'
  }
};
function getDesktopLocale(){
  let pref='auto';
  if(backend&&!backend.store?.closed){
    try{pref=backend.store.getSetting('language','auto');}catch{}
  }
  if(pref==='zh-CN'||pref==='en')return pref;
  const sys=typeof app.getLocale==='function'?app.getLocale():'';
  return /^zh/i.test(sys)?'zh-CN':'en';
}
const dt=key=>desktopI18n[getDesktopLocale()]?.[key]||desktopI18n.en[key]||key;
const getBackground=()=>{
  if(!backend||backend.store?.closed)return true;
  try{return backend.store.getSetting('backgroundMode',true);}catch{return true;}
};
function releaseBookmark(id){
  const stop=activeBookmarks.get(id);
  if(typeof stop==='function'){try{stop();}catch{}}
  activeBookmarks.delete(id);
}
function releaseAllBookmarks(){
  for(const id of [...activeBookmarks.keys()])releaseBookmark(id);
}
function activateSourceBookmark(bookmark,sourceId='default'){
  if(!bookmark||typeof app.startAccessingSecurityScopedResource!=='function')return false;
  try{
    const stop=app.startAccessingSecurityScopedResource(bookmark);
    releaseBookmark(sourceId);
    if(typeof stop==='function')activeBookmarks.set(sourceId,stop);
    return true;
  }catch{
    return false;
  }
}
function resolveDefaultPickPath(targetPath){
  if(targetPath&&existsSync(targetPath))return targetPath;
  const parent=targetPath?path.dirname(targetPath):'';
  if(parent&&existsSync(parent))return parent;
  return app.getPath('home');
}
async function pickSourceDirectory({defaultPath,title}={}){
  const options={
    title:title||dt('pickTitle'),
    defaultPath:resolveDefaultPickPath(defaultPath),
    properties:['openDirectory','showHiddenFiles','dontAddToRecent'],
    securityScopedBookmarks:true
  };
  const result=mainWin&&!mainWin.isDestroyed()
    ?await dialog.showOpenDialog(mainWin,options)
    :await dialog.showOpenDialog(options);
  if(result.canceled||!result.filePaths?.length)return {canceled:true};
  const pickedPath=result.filePaths[0];
  const bookmark=Array.isArray(result.bookmarks)&&result.bookmarks[0]?result.bookmarks[0]:null;
  return {canceled:false,path:pickedPath,bookmark};
}
function installApplicationMenu(){
  const openRoute=hash=>{
    void showWindow().then(()=>{
      if(mainWin&&!mainWin.isDestroyed()&&backend?.url){
        void mainWin.webContents.executeJavaScript(`location.hash=${JSON.stringify(hash)}`);
      }
    });
  };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label:'MemoCat',
      submenu:[
        {role:'about',label:dt('menuAbout')},
        {type:'separator'},
        {label:dt('menuSettings'),accelerator:'Command+,',click:()=>{openRoute('#settings');}},
        {type:'separator'},
        {role:'services',label:dt('menuServices')},
        {type:'separator'},
        {role:'hide',label:dt('menuHide')},
        {role:'hideOthers',label:dt('menuHideOthers')},
        {role:'unhide',label:dt('menuUnhide')},
        {type:'separator'},
        {role:'quit',label:dt('menuQuit')}
      ]
    },
    {
      label:dt('menuEdit'),
      submenu:[
        {role:'undo',label:dt('menuUndo')},
        {role:'redo',label:dt('menuRedo')},
        {type:'separator'},
        {role:'cut',label:dt('menuCut')},
        {role:'copy',label:dt('menuCopy')},
        {role:'paste',label:dt('menuPaste')},
        {role:'selectAll',label:dt('menuSelectAll')}
      ]
    },
    {
      label:dt('menuView'),
      submenu:[
        {label:dt('menuWorkspace'),accelerator:'Command+1',click:()=>{openRoute('#workspace');}},
        {label:dt('menuRecall'),accelerator:'Command+2',click:()=>{openRoute('#recall');}},
        {label:dt('menuPipeline'),accelerator:'Command+3',click:()=>{openRoute('#pipeline');}},
        {label:dt('menuStats'),accelerator:'Command+4',click:()=>{openRoute('#stats');}},
        {label:dt('menuViewSettings'),accelerator:'Command+5',click:()=>{openRoute('#settings');}},
        {type:'separator'},
        {role:'resetZoom',label:dt('menuResetZoom')},
        {role:'zoomIn',label:dt('menuZoomIn')},
        {role:'zoomOut',label:dt('menuZoomOut')},
        {type:'separator'},
        {role:'togglefullscreen',label:dt('menuFullscreen')}
      ]
    },
    {
      label:dt('menuWindow'),
      submenu:[
        {role:'minimize',label:dt('menuMinimize')},
        {role:'zoom',label:dt('menuZoom')},
        {type:'separator'},
        {role:'front',label:dt('menuFront')},
        {role:'close',label:dt('menuClose')}
      ]
    }
  ]));
}
function updateTray(){
  if(!tray||tray.isDestroyed?.())return;
  const hostText=backend?backend.url.replace(/^http:\/\//,''):'127.0.0.1:3792';
  tray.setToolTip(`${dt('trayTooltip')} (${hostText})`);
  tray.setContextMenu(Menu.buildFromTemplate([
    {label:dt('trayOpen'),click:()=>{void showWindow();}},
    {label:`${dt('trayAddress')}${hostText}`,enabled:false},
    {type:'separator'},
    {label:dt('trayBackground'),type:'checkbox',checked:getBackground(),click:item=>{setBackground(item.checked);}},
    {type:'separator'},
    {label:dt('trayQuit'),click:()=>{app.quit();}}
  ]));
}
function setBackground(enabled){
  if(backend&&!backend.store?.closed)backend.store.setSetting('backgroundMode',Boolean(enabled));
  updateTray();
}
function createTray(){
  try{
    if(tray&&!tray.isDestroyed?.()){updateTray();return;}
    const icon=nativeImage.createFromPath(path.join(__dirname,'../public/assets/app-icon-64.png')).resize({width:18,height:18});
    tray=new Tray(icon);
    tray.on('double-click',()=>{void showWindow();});
    updateTray();
  }catch{}
}
async function showWindow(){
  if(mainWin&&!mainWin.isDestroyed()){
    if(mainWin.isMinimized())mainWin.restore();
    mainWin.show();
    mainWin.focus();
    return;
  }
  const appIcon=path.join(__dirname,'../public/assets/app-icon.png');
  const workAreaWidth=screen?.getPrimaryDisplay?.()?.workAreaSize?.width||1440;
  const minWidth=Math.max(320,Math.min(360,Math.floor(workAreaWidth/4)));
  const win=new BrowserWindow({icon:appIcon,width:1320,height:900,minWidth,minHeight:420,title:'MemoCat',titleBarStyle:'hiddenInset',trafficLightPosition:{x:14,y:18},backgroundColor:'#ffffff',webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true}});
  mainWin=win;
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',(event,url)=>{if(!backend||!url.startsWith(backend.url+'/'))event.preventDefault();});
  win.on('close',event=>{if(!quitting&&getBackground()){event.preventDefault();win.hide();}});
  win.on('closed',()=>{if(mainWin===win)mainWin=null;});
  await win.loadURL(backend.url+'/?desktop=1');
}
if(process.env.MEMOCAT_VERIFY_PACKAGE!=='1'&&!app.requestSingleInstanceLock())app.exit(0);
app.on('second-instance',()=>{if(backend&&!quitting)void showWindow();});
app.on('activate',()=>{if(backend&&!quitting)void showWindow();});
app.whenReady().then(async()=>{
 if(process.env.MEMOCAT_VERIFY_PACKAGE==='1'){console.log('MEMOCAT_PACKAGE '+JSON.stringify({packaged:app.isPackaged,loginApi:typeof app.setLoginItemSettings==='function'}));app.quit();return;}

 const {userDataDirectory}=await import('./data-directory.js');
 const dataDir=process.env.MEMO_DATA_DIR||userDataDirectory({legacy:[path.join(app.getPath('userData'),'library'),path.join(__dirname,'../data')]});
 const port=Number(process.env.PORT||3792);
 const {start}=await import('./server.js');
 const startupSupported=app.isPackaged&&!process.mas;
 backend=await start({
   port,
   dataDir,
   desktopActions:{
     startupSupported,
     getStartup:()=>startupSupported?app.getLoginItemSettings({path:process.execPath}).openAtLogin:false,
     setStartup:enabled=>{if(startupSupported)app.setLoginItemSettings({openAtLogin:enabled,path:process.execPath});},
     backgroundSupported:true,
     getBackground,
     setBackground,
     setLanguage:()=>{installApplicationMenu();updateTray();},
     pickSourceDirectory,
     activateSourceBookmark,
     openDataDirectory:async directory=>{const error=await shell.openPath(directory);if(error)throw new Error(error);}
   }
 });
 for(const source of backend.store.getSetting('sources',[])){
   if(source?.bookmark)activateSourceBookmark(source.bookmark,source.id);
 }
 app.setAboutPanelOptions?.({
   applicationName:'MemoCat',
   applicationVersion:app.getVersion?.()||'0.6.0',
   copyright:'Copyright © 2026 MemoCat. Local-first offline archive.'
 });
 installApplicationMenu();
 const appIcon=path.join(__dirname,'../public/assets/app-icon.png');
 if(app.dock)app.dock.setIcon(appIcon);
 createTray();
 await showWindow();
}).catch(error=>{dialog.showErrorBox(dt('startErrTitle'),error.message+(error.code==='EADDRINUSE'?dt('startErrPort'):''));app.quit();});
app.on('before-quit',event=>{
 if(!quitting&&backend){
   event.preventDefault();
   quitting=true;
   const closing=backend;
   backend=null;
   closing.close().finally(()=>{
     releaseAllBookmarks();
     if(tray){try{tray.destroy();}catch{}tray=null;}
     app.quit();
   });
 }else{
   quitting=true;
 }
});
app.on('window-all-closed',()=>{if(!quitting&&!getBackground())app.quit();});

const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

const PROFILE_DIR = path.join(app.getPath('userData'), 'profiles');
fs.mkdirSync(PROFILE_DIR, { recursive: true });

function createWindow() {
  const win = new BrowserWindow({
    width: 1100,
    height: 800,
    webPreferences: { nodeIntegration: true, contextIsolation: false },
  });
  win.loadFile('index.html');
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());

// Save and load one mapping profile per game.
ipcMain.handle('save-profile', (_e, name, data) => {
  fs.writeFileSync(path.join(PROFILE_DIR, name + '.json'), JSON.stringify(data, null, 2));
});

ipcMain.handle('load-profile', (_e, name) => {
  const file = path.join(PROFILE_DIR, name + '.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : null;
});

ipcMain.handle('list-profiles', () =>
  fs.readdirSync(PROFILE_DIR).filter(f => f.endsWith('.json')).map(f => f.replace('.json', '')));

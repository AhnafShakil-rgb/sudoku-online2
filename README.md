# Sudoku Online

Plain HTML/CSS/JavaScript. No build step and no packages to install.

## 1. Run it on your computer (local mode)
1. Install Node.js 18 or newer from https://nodejs.org
2. Open a terminal in this folder and run: `node server.js`
3. Open http://localhost:3000

On Windows you can instead double-click `start-windows.bat`.

Do not double-click index.html; browsers block the scripts when opened as a file.

Local mode keeps everything in your browser. To try a two-player race, open a second tab, register or play as guest with another name, and search with the same settings.

## 2. Put it online (free), step by step
Firebase provides both the database and the web server, so you do not need to rent a server.

### A. Create the project
1. Go to https://console.firebase.google.com, sign in with a Google account, click **Create a project**, give it a name and finish.

### B. Turn on sign-in
2. Open **Authentication** > **Get started** > **Sign-in method**.
3. Enable **Email/Password**, **Anonymous** and **Google** (Google asks for a support email).

### C. Create the database
4. Open **Realtime Database** (not Firestore) > **Create database**. Pick the location nearest your players (Singapore for South Asia). Choose **locked mode**.

### D. Connect the game
5. Click the gear > **Project settings** > **Your apps** > the web icon `</>`. Enter a nickname and click **Register app**.
6. Copy the values inside `firebaseConfig`.
7. Open `public/js/config.js` in Notepad. Replace the line `export const firebaseConfig = null;` with:

       export const firebaseConfig = {
         apiKey: "paste yours",
         authDomain: "paste yours",
         databaseURL: "paste yours",
         projectId: "paste yours",
         appId: "paste yours"
       };

   If `databaseURL` was not in the copied text, copy the link shown at the top of the Realtime Database page. Save the file.

### E. Upload (on your Windows PC)
8. Install Node.js (LTS) from https://nodejs.org
9. Open the `sudoku-online` folder, click the address bar, type `cmd` and press Enter.
10. Run these one at a time:

        npm install -g firebase-tools
        firebase login
        firebase use --add
        firebase deploy

    At `firebase use --add`, choose your project and type `default` as the alias.
11. The last command prints a **Hosting URL** such as `https://your-project.web.app`. That is your game. Send this link to anyone.

`firebase deploy` also uploads the database security rules. To change the game later, edit the files and run `firebase deploy` again.

### Using your own server instead
On a host that runs Node.js, upload the folder and use start command `node server.js` (port comes from `PORT`). It must use HTTPS. Add your domain under Authentication > Settings > Authorized domains, and paste `database.rules.json` into Realtime Database > Rules > Publish.

## 3. Install it like an app (after it is online)
- **Android:** open your link in Chrome > menu (three dots) > **Add to Home screen** / **Install app**.
- **Windows:** open your link in Chrome or Edge > click the install icon in the address bar (Edge: menu > Apps > Install this site as an app).

This is a web app, not an APK. For a Play Store package, you can try https://www.pwabuilder.com with your online link (Google charges a developer registration fee).

## 4. Check after connecting Firebase
The Firebase connection and rules could not be tested when this project was built. Test once with a Windows PC and an Android phone:
- [ ] Register, sign out, sign in; guest; Google
- [ ] Rated match between PC and phone, chat, draw offer, resign, rematch
- [ ] Invite code, add friend, challenge (accept and decline)
- [ ] Daily puzzle, Puzzle Rush, Leaderboard, Game review, Watch

If something fails on the PC, press F12 and copy the red error. `PERMISSION_DENIED` names the path that the rules blocked.

## Limits to know before going public
- Ratings, results and times are computed in the browser, and puzzle solutions are readable by the client. A technical user can cheat. For a competitive site, move move checking and rating updates to Cloud Functions (needs the paid Blaze plan) and tighten the rules.
- `matches`, `queue` and `challenges` can be written by any signed-in user. Consider enabling App Check.
- Local mode accounts only separate profiles on one device; they are not secure.
- Not included: tournaments, clubs, forums, video lessons, paid memberships, password reset.
- Watch Firebase usage limits on the free plan: https://firebase.google.com/pricing

## Files
    server.js             web server
    database.rules.json   database security rules
    firebase.json         Firebase deploy settings
    public/js/config.js   your Firebase keys go here
    public/js/engine.js   puzzle generator and solver
    public/js/backend.js  local and Firebase data layer
    public/js/board.js    the game board
    public/js/app.js      all screens

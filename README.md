# Vine Cow and the Red Monkeys

A Pac-Man game in your browser. You are a cow made of vines. Four flaming monkeys chase you.

The game is one HTML file. There is nothing to install or build.

## Play it

1. Double-click [`pacman.html`](pacman.html). It opens in your web browser. Or double-click `Vine Cow.app`. It opens the game in Google Chrome.
2. Press **Space** to start.
3. Move with the **arrow keys** or **W A S D**.
4. Press **P** to pause.

Keep `Vine Cow.app` in the same folder as `pacman.html`.

If you download the folder from GitHub on another Mac, the system may block the app the first time. Then open Privacy and Security in the System Settings. It shows a button to open the app anyway.

On GitHub, open the file and click the download icon to save it to your computer.

## Rules

- You are the cow. Eat every dot in the maze.
- The four monkeys chase you. A monkey that touches you costs one life.
- You have three lives. You get an extra life at 10,000 points.
- The level ends when you have eaten every dot. Then the next level starts. The monkeys are faster on each level.
- The game ends when you have no lives left. The browser saves your best score.
- The game shows READY! for about 2 seconds at the start of each life. The cow does not move until you press a direction key.

| Item | Points |
| --- | --- |
| Dot | 10 |
| Power pellet | 50 |
| Monkeys in one fright | 200, then 400, 800 and 1600 |
| Fruit | 100 on level 1, then 300, 500, 700, 1000, 2000, 3000 and 5000 |

- A power pellet makes the monkeys afraid for a short time. An afraid monkey is slow and turns at random. You can eat it.
- An eaten monkey turns into eyes. It goes back to the house and comes out again.
- A fruit appears below the house after 70 dots and again after 170 dots. It stays for about 10 seconds.

## The monkeys

The four monkeys follow the rules of the real Pac-Man ghosts.

- The red monkey starts outside the house. It runs straight at you.
- The pink monkey leaves the house at once. It aims four tiles ahead of you.
- The cyan monkey leaves after 4 seconds. It aims at a spot that depends on the red monkey and on you.
- The orange monkey leaves after 8 seconds. It runs at you when it is far away. It turns back to its corner when it is close.
- The monkeys first run to their corners, then chase you. This changes several times in a level.
- The monkeys are slow in the tunnel.

## Two players

Choose **2 players** in the panel on the right. Two people play on one keyboard.

- Player 1 uses **W A S D**. Player 2 uses the **arrow keys**.
- The game picks the roles at random. One player is the cow. The other player is one monkey.
- The cow wins after it eats every dot.
- The monkey wins after it catches the cow three times.
- Press **Space** for a rematch. The game picks new roles.
- A power pellet makes the monkey afraid. The cow can then eat it for 200 points.

## Difficulty

Choose a level in the panel on the right. The level sets the speed of the monkeys. Your speed is always the same.

| Level | Monkeys | Monkey in a two-player game |
| --- | --- | --- |
| Easy | Slow | Slower than the cow |
| Medium | Classic speed | A little faster than the cow |
| Hard | A little faster than you | Faster than the cow |
| Pro | Much faster than you | Much faster than the cow |

## Music

The panel has a switch called **Mario Kart**. The switch shows a Spotify player in the panel. The music comes from Spotify, so it needs an internet connection. The rest of the game works without one.

- The **Soundtrack** list has six choices. All of them are Mario Kart World music. The first is a playlist of 75 tracks. It has Cheep Cheep Falls and Rainbow Road.
- Nintendo does not put the Mario Kart World music on Spotify. The choices are playlists and albums that fans made. Many tracks are covers or remixes.
- You can also paste a Spotify link for a playlist, an album or a track. Press **Load**.
- **Find the soundtrack** opens a Spotify search for Mario Kart World in a new tab.
- The browser saves your choice for the next time.
- The Spotify player plays previews for a visitor who is not logged in. Log in to Spotify in the same browser to hear whole songs.
- The switch **Sound effects** turns the game sounds on and off.

## Files

| File | Purpose |
| --- | --- |
| [`pacman.html`](pacman.html) | The complete game |
| `Vine Cow.app` | A small app that opens the game in Google Chrome |
| [`_check.js`](_check.js) | A test for the rules of the game. Run it with `node _check.js` in this folder. |
| [`_browser.js`](_browser.js) | A tool that plays the game in Google Chrome and saves pictures. Run it with `node _browser.js`. |
| [`DESIGN.md`](DESIGN.md) | The design decisions |
| [`PLAN.md`](PLAN.md) | The build plan |
| [`mockup.png`](mockup.png) | The first picture of the look |
| [`_mockup.js`](_mockup.js) | The tool that draws `mockup.png` |

The two tools are only for people who change the game. You do not need them to play.

## How it works

- **No dependencies.** The game is a single HTML file with plain JavaScript and the Canvas 2D API. It loads nothing else, except the Spotify player when the music switch is on.
- **Maze.** The maze is the classic map of 28 x 31 tiles, with 240 dots and 4 power pellets.
- **Movement.** Everything moves from tile centre to tile centre. The cow turns a little early at corners and remembers your last key. The monkeys choose a direction at each tile centre and never turn round on their own.
- **Sound.** The sound effects are short tones from the Web Audio API. The game holds no audio files.
- **Text.** The game draws every letter itself, pixel by pixel. The file holds no font.
- **Speed.** The game logic runs in steps of 1/120 second. The test Mac draws a frame in about 0.3 ms.

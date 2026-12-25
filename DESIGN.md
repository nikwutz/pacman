# Design of Vine Cow and the Red Monkeys

Date: 2026-12-24. Updated 2026-12-25.

## Intent

The user wants a Pac-Man game that plays like the real one, with modern graphics, a two-player mode on one keyboard, and custom characters. The game runs in a browser from one file.

## What the user decided

- The game is very similar to the real Pac-Man: the classic maze, the dots, four ghosts, power pellets, fruit and lives.
- The game is one HTML file with a canvas and plain JavaScript. It has no dependencies. The folder is `vine cow and the red monkeys` on the Desktop, with its own GitHub repository.
- The default game is the classic one-player game. The two-player mode is an option.
- Both players use one keyboard. Player 1 uses W A S D. Player 2 uses the arrow keys.
- In two-player mode there is exactly one Pac-Man and one ghost. The game assigns the two roles at random.
- The look follows the approved mockup: blue neon walls on a dark floor, warm dots, a pixel font, lives and fruit at the bottom. The picture is `mockup.png` in this folder.
- The four ghosts are flaming monkeys.
- Pac-Man is a cow made of vines.
- A music switch is called "Mario Kart". With the switch on, the game plays the Mario Kart music from Spotify. The user has a Spotify Premium account.
- The music is from Mario Kart World, not from Mario Kart 8 Deluxe.

## What I add

These are my calls. The user can change each one.

- The music comes from a Spotify player in the side panel. The game itself contains no music, so nothing is copied. The music needs an internet connection. The rest of the game works offline.
- The panel has a list of six Mario Kart World soundtracks. The user can also paste a Spotify link for a playlist, an album or a track. The game keeps the choice in the browser for the next time.
- The folder has a small app, `Vine Cow.app`. A double click opens the game in Google Chrome. The app must stay next to `pacman.html`.
- The switch shows and hides the Spotify player. Hiding it stops the music.
- The maze shape stays classic on every level.
- The monkeys use the classic ghost rules. Blinky chases, Pinky ambushes, Inky flanks and Clyde wanders. Scatter and chase phases alternate.
- The cow has three lives. An extra life comes at 10,000 points. Each level is faster than the last. The best score is saved in the browser.
- There are four difficulty levels, as in Line Tag: Easy, Medium, Hard and Pro. They set the monkey speed.
- The game has short sound effects, made with tones. A separate switch turns them on and off.
- Duel rules: the monkey wins after it catches the cow three times. The cow wins after it eats all the dots.
- Duel movement: the monkey moves from tile centre to tile centre, like the cow. A person may turn it round at any time. It cannot enter the ghost house or pass the door.
- Duel pellets: a power pellet frightens the monkey for a short time. A frightened monkey is slow. The cow can eat it for 200 points. It then returns to the house as eyes and comes back after two seconds.
- Duel speed: the difficulty applies. The monkey moves at 0.95, 1.06, 1.12 and 1.2 times the cow speed on Easy, Medium, Hard and Pro.

## Goals

- The default game plays like the real Pac-Man.
- The game runs smoothly at 60 frames per second, with no glitches.
- The picture looks polished: clean neon walls and detailed custom characters.
- The game works offline from one file, except for the Spotify music.

## Non-goals

- No music files or melodies inside the game.
- No Spotify login inside the game. The user logs in inside the Spotify player.
- No play over a network.
- No touch controls.
- No different maze shapes.

## Constraints

- One file, `pacman.html`. It loads nothing else, except the Spotify player when the music switch is on. The HUD font is drawn by the game itself, pixel by pixel, so the file holds no font.
- The canvas is 720 x 900 units. A tile is 24 units. The maze is 28 x 31 tiles.
- Google Chrome runs on the build machine in headless mode. The tests run in Node with a fake page. A second tool plays the game in Chrome and takes pictures.
- Git: commit early and often, and push after each step. The repository is https://github.com/nikwutz/pacman and this machine can push to it.

## Approaches considered

1. One HTML file with a 2D canvas. Picked. It matches Line Tag, which the user already likes, and it opens with a double click.
2. HTML with separate JavaScript modules and a build step. Rejected. It adds moving parts and gives the user nothing.
3. WebGL for the glow. Rejected. The canvas can draw this glow, and WebGL is hard to test without a browser.
4. Music written by me and played by the game. Rejected after the user asked for Spotify.
5. The Spotify Web API with a login. Rejected. It needs a registered developer app and gives the user extra work.

## The game

### Maze

The classic 28 x 31 map. It has 240 dots and 4 power pellets. The ghost house has a door at the top. The tunnels are on row 14, left and right.

### Movement

Everything moves from tile centre to tile centre. The cow turns at tile centres, with a small early-turn window, and it remembers the last key. The monkeys pick a direction at each tile centre and never reverse on their own. The tunnel wraps from one side to the other.

### Monkeys

- Blinky has red flames and starts outside the house. Pinky has pink flames, Inky has cyan flames and Clyde has orange flames. They leave the house after 0, 4 and 8 seconds.
- Scatter and chase phases last 7 s, 20 s, 7 s, 20 s, 5 s, 20 s and 5 s. Then chase lasts until the level ends.
- Blinky aims at the cow's tile. Pinky aims four tiles ahead of the cow. Inky doubles the line from Blinky to the tile two ahead of the cow. Clyde aims at the cow when he is far away and at his own corner when he is close.
- A power pellet frightens the monkeys. A frightened monkey is slow, turns at random, turns blue and loses its flames. An eaten monkey turns into eyes, goes back to the house and returns.

### Rules and score

- A dot gives 10 points. A power pellet gives 50.
- A monkey gives 200, 400, 800 and then 1600 points in one fright.
- Fruit gives 100 points on level 1 and more on later levels. It appears after 70 and 170 dots.
- The level ends when the cow has eaten every dot.

### Two-player duel

- One cow and one monkey, both played by people. The roles are random.
- The cow has three lives. A catch costs one life and puts both back at the start.
- The cow wins after it eats all the dots. The monkey wins after three catches.
- A rematch picks new random roles.

### Controls

- One player: W A S D or the arrow keys.
- Two players: Player 1 uses W A S D. Player 2 uses the arrow keys.
- Space or Enter starts a game. P pauses.
- The side panel holds the mode buttons, the difficulty, the "Mario Kart" switch, the Spotify link box and the sound switch.

### Music

- The "Mario Kart" switch shows a Spotify player in the side panel. With the switch off, the player is removed and the music stops.
- The Soundtrack list holds six Mario Kart World choices. The first one is the default. It is a playlist of 75 tracks with Cheep Cheep Falls and Rainbow Road. Nintendo does not publish this music on Spotify, so the choices are playlists and albums that fans made.
- The link box takes a Spotify link for a playlist, an album or a track. The game reads the kind and the id from the link and loads the player. The Enter key also loads the link.
- The game uses the official Spotify player script, so the music starts by itself. If that script does not load, the game shows a plain Spotify frame and the user presses play.
- A button opens a Spotify search for Mario Kart World in a new tab, so the user can copy a link.
- The game saves the choice in the browser. A link saved by an older version is not used, so the music is Mario Kart World.

### Look

- Walls: a neon blue line with a tight glow and a dark fill.
- The cow of vines: a head woven from curved vine arcs, with leaf ears, leaf cheeks, a leaf tuft and a leaf chin, cream horns and a cream muzzle. The jaw opens and closes. The eyes become crosses when a monkey catches the cow.
- The flaming monkeys: red-brown fur, a tan face, arms that reach forward, and a fire behind the head. Each monkey has its own flame colour: red, pink, cyan and orange.
- The HUD: a pixel font for the score and the high score, small cows for the lives, the fruit of the level, and in a duel the two roles.

## Testing

- `_check.js` runs the game in Node with a fake page. It checks the maze, movement, collisions, monkey rules, score, level flow, the duel, the music switch, the soundtrack list and the Spotify link reader.
- `_browser.js` plays the game in headless Google Chrome. It sends real keys, measures the cost of a frame, tests the Spotify panel and saves pictures for the visual checks.

## Left to the builder

Sprite details, exact speeds, panel layout and code structure.

# Build plan

All steps are done. The game is `pacman.html`. The app is `Vine Cow.app`.

## Seams under test

The tests drive the game only through these seams.

1. The maze data. It catches a broken map.
2. The game step, `step(dt)`, which moves the game by one frame. It catches movement, eating, collisions and the rules.
3. The key input. It catches the control mapping for one and two players.
4. The game flow, `newGame(mode, seed)`. It catches levels, lives, duel roles and winners.
5. The Spotify link reader. It catches a wrong kind or id.
6. The panel controls. It catches a Spotify player that is not shown or not removed.
7. The soundtrack list. It catches a choice that is not Mario Kart World.

## Steps

1. Scaffold and maze. Test: the map is 28 x 31, has 240 dots and 4 pellets, is left-right symmetric, and every corridor tile is reachable.
2. Cow movement. Test: the cow follows the keys, stops at walls, turns at corners, wraps in the tunnel, and never enters a wall in a long random run.
3. Dots, pellets, fruit and score. Test: each value, the fruit times and the extra life.
4. Monkeys. Test: house exit, scatter and chase targets, no reverse, fright, eaten and return, and a catch.
5. Levels, lives, game over, high score and difficulty. Test: level clear, life loss, game over and the saved high score.
6. Duel. Test: random roles over many seeds, key mapping, one monkey, win conditions and a rematch.
7. Drawing. Test: pictures of the walls, the cow, the monkeys and the HUD, checked with the picture tool and a reviewer.
8. Panel and Spotify. Test: the link reader, the soundtrack list, and the switch that shows and removes the player.
9. Sound effects. Test: tones play only when the sound switch is on.
10. Screens. Test: title, ready, pause and game over.
11. Soak test. Test: long random runs end without a stuck state.
12. README. Test: a reader finds how to play, the rules and the files.
13. Finder app. Test: the launcher finds `pacman.html` next to the app, and the system knows the app.
14. Final checks. Test: `node _check.js` passes, and `node _browser.js --keys --perf --sound --spotify --dsf=2` passes in Google Chrome.

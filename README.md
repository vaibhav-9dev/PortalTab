

PortalTab is a small browser physics project. Open it in two windows and place the windows next to each other. A ball can then move from one window to the other.

The project uses plain HTML, CSS and JavaScript. The ball is drawn on a canvas and the windows communicate using the BroadcastChannel API.

# Live Link:
https://portaltab-rho.vercel.app/

## Running it

You can use a local server:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000` in two separate browser windows. Move the windows so their left and right edges touch, with some vertical overlap.

You can also open `index.html` directly, but using a local server is more reliable for same-origin communication.

Drag from the ball and release to change its direction and speed. Press **Reset / Spawn Ball** if you want to start again.

## What is included

- Ball movement using `requestAnimationFrame` and delta time.
- Wall collisions at the top and bottom of the window.
- Drag-and-release controls to launch the ball.
- Discovery of another open window using `BroadcastChannel`.
- Window position and size updates when the window moves or resizes.
- Horizontal handoff when two windows are next to each other.
- A heartbeat message to detect when the other window has closed.
- A reset button to spawn another ball.

## BroadcastChannel messages

The application uses five message types:

| Message | What it does |
| --- | --- |
| `hello` | Announces a new window |
| `geometry` | Sends the window's screen position and size |
| `heartbeat` | Lets the other window know it is still open |
| `handoff` | Sends the ball to the other window |
| `goodbye` | Announces a normal window close |

## Checkpoint questions

### 1. What is sent when the ball crosses the edge?

The `handoff` message contains the sender ID, receiver ID, a unique transfer ID, the direction of travel, and the ball data. The ball data contains its local `y` coordinate, screen-space `screenY`, and its `vx` and `vy` velocity values.

In `transferBall()`, the global vertical position is calculated like this:

```js
const ownBounds = getWindowBounds();
const sharedY = ownBounds.y + ball.y;
```

The receiving window converts it to its own local canvas position in `acceptHandoff()`:

```js
const ownBounds = getWindowBounds();
const sharedY = message.ball.screenY;
const localY = sharedY - ownBounds.y;
```

This is important when the second window is a little higher or lower than the first one. The ball keeps the same screen-space vertical position.

### 2. What happens when the ball reaches the edge?

The `updatePhysics()` function updates the ball position on each animation frame. When the ball reaches a side, it checks whether a neighboring window is connected on that side.

If there is no neighbor, the ball hits the wall and its horizontal velocity is reversed. If a neighbor is available, `transferBall()` sends the ball data to it.

The sender sets `ball` to `null` before sending the message. This means the first window stops drawing and updating the ball straight away. The `handoffLocked` variable also prevents another transfer from being started. On the receiving side, `acceptHandoff()` checks the target window ID and the unique `transferId` before creating the ball.

## Notes

- Window positions are read using `screenX` and `screenY`.
- The top of the content area is approximated by adding `outerHeight - innerHeight` to `screenY`.
- Heartbeats are sent every 350 ms. A peer is removed after 1,350 ms without a heartbeat.
- Window geometry is sent periodically and after a resize.
- The portal check requires the windows' vertical ranges to overlap and their edges to be within 28 pixels.

## Screenshots

Add screenshots from your own test run here. It is useful to include one image showing both windows with the portal active, and another showing the ball after it has moved to the second window.

For example, save your images in a `screenshots` folder and add them like this:

<img width="1915" height="1137" alt="image" src="https://github.com/user-attachments/assets/4e4d51b4-45c4-462f-a887-84ec16e2bcef" /># PortalTab

```md
![Both windows connected](screenshots/connected.png)
```

## Hosting

This is a static project, so it can be hosted using GitHub Pages, Netlify or Vercel. No build step is needed. After deployment, open the same deployed URL in both windows so they share the same origin.

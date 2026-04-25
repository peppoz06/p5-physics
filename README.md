Tilt & Shake — 3D Spheres in a Frosted Cube

This is a single-page, mobile-first demo that shows pastel spheres inside a translucent/frosted cube. On mobile it uses device orientation/motion to tilt the gravity; on desktop you can drag the pointer or use arrow keys.

Files added/modified:
- index.html — entry page, small UI
- style.css — updated mobile-first layout and UI styles
- main.js — main Three.js + cannon-es implementation (module)

How to run
1. No bundler required. Serve the folder over a local static server because module imports from CDN need it.

On macOS or Linux (from the project root):

```bash
# Python 3
python3 -m http.server 8000
# or using Node (if installed)
npx http-server -c-1 .
```

2. Open http://localhost:8000 in your browser.

Notes
- On iOS Safari, you must tap "Enable motion controls" and accept the permission prompt.
- For best mobile performance, close other apps and use Chrome or Safari mobile.

Limitations & next steps
- This demo uses cannon-es via CDN for simplicity. For production, consider bundling and minimizing.
- You can improve visuals by adding screen-space reflections, bloom, or a better environment map.


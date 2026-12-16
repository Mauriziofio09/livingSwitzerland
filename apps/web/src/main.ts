import './cesium-base.ts';
import '@fontsource-variable/inter';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import './style.css';
import { playOpening, setView, VIEWS, type ViewName } from './scene/camera.ts';
import { createScene } from './scene/setup.ts';
import { addRailLines } from './layers/rail.ts';
import { addWater } from './layers/water.ts';
import { createHud } from './ui/hud.ts';

/** Test hooks for the screenshot script. */
declare global {
  interface Window { __ls?: { ready: boolean; camera?: () => { lon: number; lat: number; height: number } } }
}

const params = new URLSearchParams(location.search);
const hudRoot = document.getElementById('hud')!;
const veil = document.getElementById('veil')!;
const { creditContainer } = createHud(hudRoot);
window.__ls = { ready: false };

const widget = await createScene(document.getElementById('scene')!, creditContainer);
const { scene } = widget;
window.__ls.camera = () => {
  const c = scene.camera.positionCartographic;
  return { lon: (c.longitude * 180) / Math.PI, lat: (c.latitude * 180) / Math.PI, height: c.height };
};
if (params.get('debug') === '1') scene.debugShowFramesPerSecond = true;

const requested = params.get('view') as ViewName | null;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
if (requested && requested in VIEWS) setView(scene, VIEWS[requested]);
else if (reducedMotion) setView(scene, VIEWS.openingEnd);
else playOpening(scene, VIEWS.openingStart, VIEWS.openingEnd, 55);

const layers = await Promise.all([addWater(scene), addRailLines(scene)]);

// Lift the veil once the first terrain tiles are drawn (or after 8 s at the latest).
const lift = () => veil.classList.add('lifted');
const fallback = setTimeout(lift, 8000);
const removeTileListener = scene.globe.tileLoadProgressEvent.addEventListener((queued: number) => {
  if (queued === 0 && scene.globe.tilesLoaded) {
    clearTimeout(fallback);
    lift();
    removeTileListener();
  }
});

// "ready" = all tiles and layers loaded; used by the screenshot script.
scene.postRender.addEventListener(() => {
  const primsReady = [layers[0], ...layers[1]].every((p) => p.ready);
  window.__ls!.ready = scene.globe.tilesLoaded && primsReady;
});

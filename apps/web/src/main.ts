import './cesium-base.ts';
import '@fontsource-variable/inter';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import './style.css';
import { zurichDate } from '@ls/shared';
import { loadDays, loadNetwork } from './data/load.ts';
import { addRailLines } from './layers/rail.ts';
import { addStations } from './layers/stations.ts';
import { TrainLayer } from './layers/trains.ts';
import { addWater } from './layers/water.ts';
import { playOpening, setView, VIEWS, type ViewName } from './scene/camera.ts';
import { createScene } from './scene/setup.ts';
import { SimClock } from './sim/clock.ts';
import { TrainSet, type VisibleTrain } from './sim/trains.ts';
import { createHud } from './ui/hud.ts';

/** Test hooks for the screenshot and check scripts. */
declare global {
  interface Window {
    __ls?: {
      ready: boolean;
      camera?: () => { lon: number; lat: number; height: number };
      trains?: () => VisibleTrain[];
      clock?: SimClock;
    };
  }
}

const params = new URLSearchParams(location.search);
const clock = new SimClock(params);
let visible: VisibleTrain[] = [];
const hudRoot = document.getElementById('hud')!;
const veil = document.getElementById('veil')!;
const { creditContainer } = createHud(hudRoot, {
  time: () => clock.now(),
  trains: () => visible.filter((v) => v.status === 'moving' || v.status === 'stopped').length,
});
window.__ls = { ready: false, clock, trains: () => visible };

const widget = await createScene(document.getElementById('scene')!, creditContainer);
const { scene } = widget;
window.__ls.camera = () => {
  const c = scene.camera.positionCartographic;
  return { lon: (c.longitude * 180) / Math.PI, lat: (c.latitude * 180) / Math.PI, height: c.height };
};

const requested = params.get('view') as ViewName | null;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
if (requested && requested in VIEWS) setView(scene, VIEWS[requested]);
else if (reducedMotion) setView(scene, VIEWS.openingEnd);
else playOpening(scene, VIEWS.openingStart, VIEWS.openingEnd, 55);

const [water, rails, network] = await Promise.all([addWater(scene), addRailLines(scene), loadNetwork()]);

// Trains: today's and yesterday's service days; reload when the date changes.
let serviceDate = zurichDate(clock.now());
let trainSet = new TrainSet(network, await loadDays(serviceDate));
const departures = network.file.stations.map(() => 0);
for (const day of await loadDays(serviceDate)) for (const t of day.trips) for (const i of network.file.patterns[t.pattern]!.stops) departures[i]!++;
addStations(scene, network.file, departures);
const trainLayer = new TrainLayer(scene);

setInterval(async () => {
  const d = zurichDate(clock.now());
  if (d !== serviceDate) { serviceDate = d; trainSet = new TrainSet(network, await loadDays(d)); }
}, 10_000);

scene.preRender.addEventListener(() => {
  visible = trainSet.update(clock.now(), clock.epoch);
  trainLayer.update(visible, scene.camera.positionWC);
});

if (params.get('debug') === '1') {
  scene.debugShowFramesPerSecond = true;
  const dbg = document.createElement('div');
  dbg.id = 'debug';
  document.body.append(dbg);
  setInterval(() => {
    const moving = visible.filter((v) => v.status === 'moving').length;
    dbg.textContent = `trains visible ${visible.length} (moving ${moving})\ntrips loaded ${trainSet.trips.length}\nnetwork ${network.file.version}\nfeed: timetable only (live data: Milestone 3)`;
  }, 500);
}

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

scene.postRender.addEventListener(() => {
  window.__ls!.ready = scene.globe.tilesLoaded && [water, ...rails].every((p) => p.ready);
});

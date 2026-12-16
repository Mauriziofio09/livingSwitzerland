// Cesium loads workers and textures from this URL. It must be set before Cesium runs, so main.ts imports this first.
declare global {
  interface Window { CESIUM_BASE_URL: string }
}
window.CESIUM_BASE_URL = '/cesium/';
export {};

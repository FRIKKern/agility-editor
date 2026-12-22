// Films a tab: every picture Chrome draws, with its time, then played into one video by Chrome itself. Below the page a
// line shows the keys pressed. Nothing in the video tells which version it shows.
import { setTimeout as sleep } from 'node:timers/promises';

/** @typedef {{ at: number, picture?: string, key?: string }} Frame */

/** Starts filming the tab at `url` on this Chrome. @param {number} port @param {string} url */
export async function film(port, url) {
  /** @type {any[]} */ const tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const socket = new WebSocket(tabs.find((tab) => tab.url === url).webSocketDebuggerUrl);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
  /** @type {Frame[]} */ const frames = [];
  let id = 0;
  const send = (/** @type {string} */ method, params = {}) => socket.send(JSON.stringify({ id: ++id, method, params }));
  socket.onmessage = ({ data }) => {
    const { method, params } = JSON.parse(String(data));
    if (method !== 'Page.screencastFrame') return;
    frames.push({ at: performance.now(), picture: params.data });
    send('Page.screencastFrameAck', { sessionId: params.sessionId });
  };
  send('Page.startScreencast', { format: 'jpeg', quality: 85, everyNthFrame: 1 });
  return {
    say: (/** @type {string} */ key) => { frames.push({ at: performance.now(), key }); },
    async stop() {
      send('Page.stopScreencast');
      await sleep(200);
      frames.push({ at: performance.now() });
      socket.close();
      return frames;
    },
  };
}

/** Plays the frames at their own pace on an empty tab and records them. Returns the video, as base64.
 * @param {{ evaluate: (code: string) => Promise<any> }} tab @param {Frame[]} frames @param {number} width */
export async function play(tab, frames, width) {
  await tab.evaluate('frames = []; undefined');
  const first = frames[0].at;
  for (const { at, picture = '', key = '' } of frames) await tab.evaluate(`(async () => {
    const image = ${JSON.stringify(picture)} && await createImageBitmap(await (await fetch(
      'data:image/jpeg;base64,${picture}')).blob());
    frames.push({ at: ${at - first}, image, key: ${JSON.stringify(key)} }); })()`);
  // An evaluation may take 30 s at most, so the recording runs by itself and is asked for.
  await tab.evaluate(`(() => {
    const board = document.createElement('canvas'), pen = board.getContext('2d'), line = 48, keys = [];
    board.width = ${width};
    board.height = 900 + line;
    const draw = (image) => {
      if (image) pen.drawImage(image, 0, 0, board.width, 900);
      pen.fillStyle = '#111';
      pen.fillRect(0, 900, board.width, line);
      pen.fillStyle = '#fff';
      pen.font = '20px sans-serif';
      let from = keys.length - 1;
      while (from > 0 && pen.measureText(keys.slice(from - 1).join('  ')).width < board.width - 32) from--;
      pen.fillText(keys.slice(Math.max(0, from)).join('  '), 16, 900 + 31);
    };
    const recorder = new MediaRecorder(board.captureStream(30), { mimeType: 'video/webm;codecs=vp8',
      videoBitsPerSecond: 4000000 }), parts = [];
    recorder.ondataavailable = ({ data }) => parts.push(data);
    recorder.onstop = () => {
      const reader = new FileReader();
      reader.onload = () => { video = reader.result.split(',')[1]; };
      reader.readAsDataURL(new Blob(parts));
    };
    video = '';
    draw(frames.find(({ image }) => image)?.image);
    recorder.start();
    for (const { at, image, key } of frames) setTimeout(() => { if (key) keys.push(key); draw(image); }, at);
    setTimeout(() => recorder.stop(), frames[frames.length - 1].at + 300);
  })()`);
  await sleep(frames[frames.length - 1].at - first + 300);
  for (let i = 0; i < 40; i++) {
    const video = await tab.evaluate('video');
    if (video) return video;
    await sleep(250);
  }
  throw new Error('the video was never finished');
}

// Runs the agent off the main thread so the page stays smooth while it thinks.
self.window = self;
importScripts("az.js");

const models = {};

function getModel(n) {
  if (!models[n]) {
    importScripts(`models/hex${n}.js`);
    models[n] = AZ.loadModel(self.AZ_MODELS[n]);
  }
  return models[n];
}

onmessage = ({ data: { id, n, moves, sims } }) => {
  const model = getModel(n);
  const flip = (i) => (i % n) * n + ((i / n) | 0);

  // the network always sees the board as the player to move, so White's turns are transposed
  let board = new Int8Array(n * n);
  moves.forEach((m, k) => { board = AZ.step(board, n, k % 2 ? flip(m) : m).board; });
  const white = moves.length % 2 === 1;
  const real = (arr) => Array.from(arr, (_, i) => arr[white ? flip(i) : i]);

  // a few shorter searches first, so the page can show the search settling
  const stages = sims ? [27, 9, 3, 1].map((d) => Math.max(1, Math.round(sims / d))) : [0];
  stages.forEach((s, k) => {
    const r = AZ.search(model, board, s);
    const prior = real(r.prior);
    const visits = s ? real(r.visits).map((v) => v / s) : null;
    const from = visits || prior;
    postMessage({
      id, sims: s, prior, visits,
      move: from.indexOf(Math.max(...from)),
      black: ((white ? -r.rootValue : r.rootValue) + 1) / 2,
      done: k === stages.length - 1,
    });
  });
};

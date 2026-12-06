// CHECK_THROTTLE=<n>: every page a browser opens after throttle(browser) runs its CPU n times slower (CDP Emulation.setCPUThrottlingRate), the
// calibration page included, so a slow runner can be reproduced on a fast machine: a check that passes three times at
// CHECK_THROTTLE=3 holds on the slowest CI runners seen.
export function throttle(b, rate = Number(process.env.CHECK_THROTTLE) || 0) {
  if (!(rate > 1)) return b;
  const newContext = b.newContext.bind(b);
  b.newContext = async (...a) => {
    const ctx = await newContext(...a);
    ctx.on('page', p => { ctx.newCDPSession(p).then(c => c.send('Emulation.setCPUThrottlingRate', { rate })).catch(() => {}); });
    return ctx;
  };
  console.log(`throttle: every page's CPU ${rate}x slower`);
  return b;
}

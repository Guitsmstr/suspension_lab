/**
 * Chromium flags for the browser suites. Software rendering by default, so
 * they run anywhere; `CHECK_GPU=1` uses the Mac's GPU, which draws the Cocora
 * valley many times faster and closer to what players see.
 */
export const GL_ARGS = process.env.CHECK_GPU === '1' && process.platform === 'darwin'
  ? ['--use-angle=metal', '--enable-gpu']
  : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

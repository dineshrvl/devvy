// imagetracerjs ships no types. Only the call this app makes is described.
declare module 'imagetracerjs' {
  const tracer: { imagedataToTracedata(img: { width: number; height: number; data: Uint8ClampedArray }, options: Record<string, unknown>): any };
  export default tracer;
}

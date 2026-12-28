// A package ships no speech model, and its voice files cannot load from file://.
export const voiceAvailable = (): boolean => import.meta.env.DEV;

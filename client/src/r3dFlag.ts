/** The server-free dev pages of `?r3d=`: the demo (#301), the gallery (#303), the lights (#304), the woodland (#306), the cove (#329), the mood (#307), the sunlight (#307) the effects (#308), the liquids (#324), the lich (#358), the stonework (#380), the pond (#360), the demon (#379), the Ranger (#486) and the Blender comparison (#514). */
export function r3dPage(search: string): 'demo' | 'gallery' | 'lights' | 'woodland' | 'cove' | 'mood' | 'sunlight' | 'fx' | 'liquids' | 'lich' | 'stone' | 'pond' | 'demon' | 'dragon' | 'ranger' | 'blender' | null {
  const p = new URLSearchParams(search).get('r3d');
  return p === 'demon' || p === 'ranger' || p === 'blender' || p === 'dragon' || p === 'pond' || p === 'demo' || p === 'gallery' || p === 'lights' || p === 'woodland' || p === 'cove' || p === 'mood' || p === 'sunlight' || p === 'fx' || p === 'liquids' || p === 'lich' || p === 'stone' ? p : null;
}

/** `?r3d=demo`, `?r3d=gallery`, `?r3d=lights`, `?r3d=woodland`, `?r3d=cove`, `?r3d=mood`, `?r3d=sunlight`, `?r3d=fx`, `?r3d=liquids`, `?r3d=lich`, `?r3d=stone`, `?r3d=pond`, `?r3d=demon`, `?r3d=ranger` or `?r3d=blender`: a dev scene of the 3D view, no server and no login needed. */
export function isR3dDemo(search: string): boolean {
  return r3dPage(search) !== null;
}

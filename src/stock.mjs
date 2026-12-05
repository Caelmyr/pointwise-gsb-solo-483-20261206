export const inlet = Object.freeze({pressure:4, reflection:-.5});
export const pipe = Object.freeze({cells:3, feedClocks:4, witnessClocks:13, volume:4, min:3,max:7});
export const strokes = Object.freeze([0,.5,1,1.5,2]);
export const caps = Object.freeze({
  hard:Object.freeze({label:'Hard cap',reflection:.5}),
  relief:Object.freeze({label:'Relief cap',reflection:-.5}),
});
export const branches = Object.freeze({
  short:Object.freeze({label:'Short return',serial:'SR-103',distance:1,echo:.5}),
  long:Object.freeze({label:'Long return',serial:'LR-224',distance:2,echo:.5}),
  unknown:Object.freeze({label:'Unread return ruler',serial:'UR-015',distance:null,echo:.5}),
});
export const reception = Object.freeze({clocks:17,max:6});

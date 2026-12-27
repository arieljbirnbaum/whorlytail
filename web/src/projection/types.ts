/** `zt` is pixels per cycle: one `band.scale` spans `zt` pixels on every track. */
export type Camera = {
  readonly x0: number;
  readonly t0: number;
  readonly zs: number;
  readonly zt: number;
};

export type IdealizedCamera = {
  readonly s0: number;
  readonly t0: number;
  readonly zs: number;
  readonly zt: number;
};

/** The track headers' measured box, inside the calendar. */
export type HeaderStrip = {
  readonly left: number;
  readonly height: number;
};

/** `top` is where the track headers end and visible time begins. */
export type Viewport = {
  readonly top: number;
  readonly headersLeft: number;
  readonly width: number;
  readonly height: number;
  readonly centerX: number;
  readonly centerY: number;
};

export type ScreenPoint = {
  readonly x: number;
  readonly y: number;
};

export type WorldPoint = {
  readonly s: number;
  readonly t: number;
};

export type TrackBand = {
  readonly trackId: string;
  readonly scale: number;
  readonly contentLeft: number;
  readonly contentRight: number;
};

export type ScaleLayout = {
  readonly bands: readonly TrackBand[];
  readonly bandWidth: number;
  readonly gutterWidth: number;
  readonly contentMin: number;
  readonly contentMax: number;
};

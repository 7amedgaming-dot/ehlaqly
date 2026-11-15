import { Composition } from 'remotion';
import { Promo, DURATION, FPS } from './Promo';

export const Root = () => (
  <>
    <Composition id="Vertical" component={Promo} durationInFrames={DURATION} fps={FPS} width={1080} height={1920} defaultProps={{ landscape: false }} />
    <Composition id="Landscape" component={Promo} durationInFrames={DURATION} fps={FPS} width={1920} height={1080} defaultProps={{ landscape: true }} />
  </>
);

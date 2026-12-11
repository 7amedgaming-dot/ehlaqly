export const canSkipIntro = (phase: 'in' | 'out' | 'gone') => phase === 'in';

export const shouldPlayIntro = (playedBefore: boolean, reduceMotion: boolean) => !playedBefore && !reduceMotion;

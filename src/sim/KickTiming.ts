import type { KickRequest } from './types';

/** Total duration of the kick animation/action. */
export function kickDuration(kind: KickRequest['kind']): number {
  switch (kind) {
    case 'pass':
      return 0.42;
    case 'through':
      return 0.45;
    case 'lob':
    case 'cross':
    case 'clear':
      return 0.62;
    case 'shot':
    case 'finesse':
      return 0.66;
    case 'chip':
      return 0.6;
    case 'gkthrow':
      return 0.9;
    case 'gkpunt':
      return 1.0;
    case 'throwin':
      return 0.95;
    case 'header':
      return 0.6;
  }
}

/** Time after the start of the kick action at which the ball is struck. */
export function kickContactTime(kind: KickRequest['kind']): number {
  switch (kind) {
    case 'pass':
      return 0.13;
    case 'through':
      return 0.15;
    case 'lob':
    case 'cross':
    case 'clear':
      return 0.22;
    case 'shot':
    case 'finesse':
      return 0.24;
    case 'chip':
      return 0.22;
    case 'gkthrow':
      return 0.45;
    case 'gkpunt':
      return 0.5;
    case 'throwin':
      return 0.52;
    case 'header':
      return 0.2;
  }
}

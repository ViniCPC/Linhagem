import { Component, input } from '@angular/core';
const paths = {
  lock: 'M7 10V7a5 5 0 0 1 10 0v3 M5 10h14v11H5z M12 14v3',
  mail: 'M3 5h18v14H3z M3 6l9 7 9-7',
  eye: 'M2 12s3.7-7 10-7 10 7 10 7-3.7 7-10 7S2 12 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  hidden:
    'M3 3l18 18 M9 5.5a12 12 0 0 1 3-.5c6 0 10 7 10 7a20 20 0 0 1-3.5 4.3 M6 7C3.5 9 2 12 2 12s4 7 10 7c1.7 0 3.3-.5 4.7-1.3',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z M9 9a3 3 0 0 1 6 0c0 2-3 2.3-3 5 M12 17h.01',
  shield: 'M12 2l8 3v6c0 5-4 9-8 11-4-2-8-6-8-11V5z M8 12l3 3 5-6',
  exit: 'M10 3H4v18h6 M10 12h11m-4-4 4 4-4 4',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0z M15 15l6 6',
  plus: 'M12 4v16M4 12h16',
  close: 'M5 5l14 14M19 5 5 19',
  book: 'M4 3h14a2 2 0 0 1 2 2v16H6a2 2 0 0 1-2-2V3z M4 17h16 M8 3v14',
  leaf: 'M3 20c1-6 5-9 12-12 M5 16C1 5 14 6 21 2c0 12-5 18-16 14',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z M4 21v-2a8 8 0 0 1 16 0v2',
  back: 'M20 12H4m6-6-6 6 6 6',
  plusbook: 'M3 3h13v18H3z M7 3v18 M17 10h6m-3-3v6',
};
@Component({
  selector: 'ui-icon',
  standalone: true,
  template:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path [attr.d]="paths[name()]"/></svg>',
  styles: [
    ':host{display:inline-flex;width:1.15em;height:1.15em;flex-shrink:0}svg{width:100%;height:100%}',
  ],
})
export class Icon {
  readonly name = input.required<keyof typeof paths>();
  readonly paths = paths;
}

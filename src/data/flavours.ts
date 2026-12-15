export interface Flavour {
  id: number;
  name: string;
  liquid: string;
  cap: string;
  ink: string;
  fruit: string;
}

export const FLAVOURS: Flavour[] = [
  { id: 0, name: 'PEACH FIZZ', liquid: '#F27A3C', cap: '#E25B45', ink: '#E8673E', fruit: 'peach' },
  { id: 1, name: 'APRICOT FIZZ', liquid: '#F39A2E', cap: '#E58A2A', ink: '#E8942F', fruit: 'apricot' },
  { id: 2, name: 'ROSE FIZZ', liquid: '#EC6E8F', cap: '#D9567A', ink: '#D9567A', fruit: 'rose petal' },
  { id: 3, name: 'BLOOD ORANGE', liquid: '#D63A2C', cap: '#C7332B', ink: '#C7332B', fruit: 'blood orange' },
  { id: 4, name: 'MANGO FIZZ', liquid: '#F4AA2C', cap: '#E39A22', ink: '#E7A229', fruit: 'mango' },
  { id: 5, name: 'RASPBERRY', liquid: '#D6436A', cap: '#C93A5C', ink: '#C93A5C', fruit: 'raspberry' },
  { id: 6, name: 'GUAVA FIZZ', liquid: '#EF7464', cap: '#E2665E', ink: '#E2665E', fruit: 'guava' },
  { id: 7, name: 'NECTARINE', liquid: '#EA5A30', cap: '#D9502F', ink: '#D9502F', fruit: 'nectarine' },
];

export const BOTTLE_TILTS: number[] = [
  0.10, -0.15, 0.07, -0.09, 0.14, -0.06, 0.12, -0.13,
  0.08, -0.11, 0.15, -0.07, 0.09, -0.14, 0.06, -0.10,
];

export interface StoryStep {
  tag: string;
  title: string;
  body: string;
}

export const STORY_STEPS: StoryStep[] = [
  {
    tag: '01 — Fruit',
    title: 'REAL FRUIT',
    body: 'Made with real fruit juice and a splash of sparkling water. Bright, refreshing and naturally delicious.',
  },
  {
    tag: '02 — Bubbles',
    title: 'LIGHT FIZZ',
    body: 'Fine bubbles, never harsh. A soft sparkle that lifts the fruit instead of hiding it under gas.',
  },
  {
    tag: '03 — Sugar',
    title: 'NO SUGAR ADDED',
    body: 'Sweetened only by ripe fruit, with 40% less sugar than classic soda and nothing artificial inside.',
  },
];

export const LABEL_SHEET_URL =
  'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261120_070622_93733524-ae88-4030-bcf5-052bfac8f786.png&w=2048&q=90';

export const BH = 2.43;
export const BOTTLE_COUNT = 16;

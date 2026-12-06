'use strict';

globalThis.BOfficeVariants = {
  retro: {
    name: '야간 개발실',
    description: '월넛 책상과 CRT, 와인색 소파가 있는 조용한 작업실.',
    backdrop: '#141c29',
    walls: ['#573c48', '#73515a'],
    trim: ['#302735', '#c18a98'],
    partition: ['#9c747b', '#654b5d', '#4d394c'],
    floor: {
      studio: ['#8d5b38', '#74492f'], quiet: ['#76503a', '#65412e'],
      lounge: ['#496988', '#405e7b'], cafe: ['#716f74', '#515661'], retreat: ['#797066', '#665a54'],
    },
    furniture: [],
  },
  hotel: {
    name: '그랜드 라운지',
    description: '황동 조명과 두꺼운 벽, 긴 리셉션 바가 있는 호텔풍 오피스.',
    backdrop: '#29242a',
    walls: ['#c89853', '#e2bd7e'],
    trim: ['#694732', '#f0ce87'],
    partition: ['#e5bf83', '#b88c4b', '#936538'],
    floor: {
      studio: ['#ac8459', '#97734f'], quiet: ['#ba9974', '#a28366'],
      lounge: ['#ba7344', '#a2603a'], cafe: ['#b49877', '#a38563'], retreat: ['#a79378', '#8c795f'],
    },
    furniture: [['plant', 234, 88]],
  },
  lab: {
    name: '에이전트 랩',
    description: '구리빛 작업석, 청록색 장비, 공유 콘솔이 있는 야간 랩.',
    backdrop: '#141b2b',
    walls: ['#293c55', '#364b66'],
    trim: ['#172735', '#6695a1'],
    partition: ['#56838a', '#365564', '#294653'],
    floor: {
      studio: ['#b97955', '#985c47'], quiet: ['#806273', '#6a5065'],
      lounge: ['#4b6278', '#3e546d'], cafe: ['#685e6c', '#514759'], retreat: ['#7f737c', '#685f6e'],
    },
    furniture: [['screenH', 86, 101], ['screenH', 152, 101]],
  },
};

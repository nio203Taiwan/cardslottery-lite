export interface Card {
  id: string;        // 檔名＋大小＋修改時間，重新匯入同一張照片會對到同一筆
  name: string;
  dataUrl: string;   // 壓縮後顯示用（長邊 1600px）
  excluded: boolean; // 不放入抽卡池
  drawn: boolean;
}

export interface Settings {
  perDraw: 1 | 2;
  plannedCards: number; // 彩排確定的分享張數：最後一張讀完時溫度剛好到 100°C
  autoMusic: boolean;
}

export interface Thermo {
  temp: number;
  shared: number;
  history: { temp: number; shared: number; drawIds?: string[] }[];
}

export const DEFAULT_SETTINGS: Settings = {
  perDraw: 2,
  plannedCards: 8,
  autoMusic: true,
};

export const START_TEMP = 20;

export interface Meridian {
  id: string; name: string; short: string; color: string;
  yin_yang: string; element: string; description: string; flow: string;
}

export interface Acupoint {
  id: string; name: string; pinyin: string; code: string; meridian_id: string;
  view: 'front' | 'back'; side: 'both' | 'mid'; x: number; y: number;
  location: string; indication: string; massage: string; moxa: string; caution: string;
  pregnancy_risk: boolean; common: boolean; tags: string[];
}

export interface ConditionPoint {
  condition_id: string; acupoint_id: string; reason: string;
  name: string; code: string; meridian_id: string; view: string; side: string; x: number; y: number;
}

export interface Condition {
  id: string; name: string; category: string; summary: string; symptoms: string;
  massage_guide: string; moxa_guide: string; caution: string;
  suitable_moxa: boolean; points: ConditionPoint[];
}

export interface Bootstrap {
  meridians: Meridian[];
  acupoints: Acupoint[];
  conditions: Condition[];
  meta: Record<string, string>;
  counts: { meridians: number; acupoints: number; conditions: number; common: number };
}

export interface QuizQuestion {
  id: string; stem: string; location: string; answer: string;
  options: { id: string; name: string }[];
}

import type { DemoRules } from './types';

export type TimeRuleSnapshot = Pick<DemoRules, 'arrivalStartBeforeMinutes' | 'arrivalEndBeforeMinutes' | 'matchEndEarliestAfterMinutes' | 'matchEndLatestAfterMinutes' | 'departureTailMinutes' | 'earlyDepartureAfterMinutes'>;

export interface TimeEvidenceSource {
  id: string; title: string; publisher: string; url: string; relatedUrl?: string; stationId?: string;
  period: string; kind: string; location: string; finding: string; use: string; limitation: string;
}

export interface HistoricalResult {
  id: number; date: string; league: string; kickoff: string; home: string; away: string; score: string; stadium: string;
  finish?: { first: number; second: number; url: string };
  lastPlay?: { minute: string; url: string };
}
export interface CupRecord {
  id: number; date: string; kickoff: string; home: string; away: string; score: string; seconds: number; extra: boolean;
}
export interface RailRecord {
  line: string; section: string; hours: string; percent: number; page: number; stationIds: string[];
}
export interface AnnualEvidence {
  fromDate: string; throughDate: string;
  months: { month: string; url: string; matches: HistoricalResult[] }[];
  cup: CupRecord[];
  sapporoWeeks: { start: string; end: string; links: { label: string; url: string }[] }[];
}
export interface TransportCase {
  sourceId: string; date: string; kickoff: string; stadiumId: string; stationId: string;
  arrivalDown: string[]; arrivalUp: string[]; departureDown: string[]; departureUp: string[];
}
export interface TimeEvidence {
  schemaVersion: 1; reviewedOn: string; reviewedRuleVersion: string; sources: TimeEvidenceSource[];
  reviewedRules: TimeRuleSnapshot;
  baselineReview?: { ruleVersion: string; rules: TimeRuleSnapshot };
  duration: { sourceId: string; halftimeSourceId: string; halftimeSeconds: number; seasons: { year: number; gameSeconds: number }[] };
  kashima?: { sourceId: string; stadiumId: string; minutesBefore: number; games: number; arrivedPercent: number };
  todoroki: { sourceId: string; arrivalPeakMinutes: number; departureReportedUntilMinutes: number; grainMinutes: number; stationId: string; stadiumId: string };
  kokuritsu: { sourceId: string; date: string; kickoff: string; earlyExitMinutes: number; endMinutes: number; exitCompleteMinutes: number };
  transportCases: TransportCase[];
}

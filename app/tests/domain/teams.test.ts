import { describe, expect, it } from 'vitest';
import { parseRoute, routeUrl } from '../../src/app/router';
import { combineDatasets } from '../../src/data/combine';
import { teamNames } from '../../src/data/teamNames';
import { findTeams, placeCandidates, teamSchedule } from '../../src/domain/search';
import { decemberSchedule } from '../fixtures/decemberSchedule';

const { j1, j2 } = decemberSchedule;
const data = combineDatasets(j1, j2);

describe('team directory and schedules', () => {
  it('finds every club by its name and reading without limiting the directory to eight suggestions', () => {
    expect(findTeams(data.teams, '　')).toHaveLength(40);
    for (const team of data.teams) {
      for (const term of [team.name, ...teamNames[team.id]]) {
        expect(findTeams(data.teams, term)).toContain(team);
        expect(placeCandidates(data, term).map(c => c.place)).toContainEqual({ type: 'club', id: team.id });
      }
    }
    expect(findTeams(data.teams, '横浜').map(t => t.id)).toEqual(['team-yokohamafm', 'team-yokohamafc']);
    expect(findTeams(j1.teams, '横浜 ｆﾏﾘﾉｽ')[0].id).toBe('team-yokohamafm');
    expect(findTeams(j2.teams, 'うらわ')).toEqual([]);
    expect(findTeams(data.teams, '・')).toEqual([]);
    expect(placeCandidates(data, 'うらわ駅').every(c => c.place.type === 'station')).toBe(true);
  });

  it('partitions all home and away games once per club including changes and unknown dates', () => {
    for (const team of data.teams) {
      const { upcoming, earlier, undated } = teamSchedule(data, team.id, '2027-02-28');
      const all = [...earlier, ...upcoming, ...undated];
      expect(all).toHaveLength(38);
      expect(new Set(all.map(m => m.id)).size).toBe(38);
      expect(all.filter(m => m.homeTeamId === team.id)).toHaveLength(19);
      expect(all.filter(m => m.awayTeamId === team.id)).toHaveLength(19);
      expect(undated.every(m => m.matchDate === null)).toBe(true);
    }
    const tokyo = teamSchedule(data, 'team-fctokyo', '2027-03-13');
    expect(tokyo.upcoming[0].matchDate).toBe('2027-03-14');
    expect(teamSchedule(j1, 'team-kyoto', '2027-07-01').undated).toHaveLength(2);
  });

  it('uses the published alternatives on either side of the reference day, never the anchor date', () => {
    const pending = j2.matches.find(m => m.id.endsWith('omiya-iwata'))!;
    const custom = { ...j2, matches: [{ ...pending, matchDate: '2027-01-01' }] };
    expect(teamSchedule(custom, 'team-omiya', '2027-02-28').upcoming).toEqual(custom.matches);
    expect(teamSchedule(custom, 'team-omiya', '2027-03-01').earlier).toEqual(custom.matches);
  });

  it('uses the team ID from the path while keeping the selected day and view', () => {
    const search = parseRoute('#/search?date=2027-03-13&place=station:st-tama&view=calendar', data);
    const url = routeUrl('/teams/team-tokyov', search);
    expect(url).not.toContain('place=');
    const schedule = parseRoute(url, data);
    expect(schedule).toMatchObject({ ...search, path: '/teams/team-tokyov', place: { type: 'club', id: 'team-tokyov' } });
    expect(routeUrl('/search', schedule)).toContain('place=club%3Ateam-tokyov');
    expect(parseRoute(url, j2).place).toEqual({ type: 'all' });
  });
});

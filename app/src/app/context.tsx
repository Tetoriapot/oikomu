import { createContext, useContext } from 'react';
import type { DemoDataset } from '../domain/types';
import type { Route } from './router';
import type { LeaguePlaces } from '../domain/search';

export interface AppData { data: DemoDataset; leaguePlaces?: LeaguePlaces }
export const AppContext = createContext<(AppData & { route: Route }) | null>(null);
export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error('AppContext is missing');
  return value;
}

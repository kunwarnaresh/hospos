// Every command the store can run: day-to-day service and master data.
import { adminCommands } from './admin';
import { commands as serviceCommands } from './domain';
import { purchasingCommands } from './purchasing';

export const allCommands = { ...serviceCommands, ...adminCommands, ...purchasingCommands };

export type Commands = typeof allCommands;

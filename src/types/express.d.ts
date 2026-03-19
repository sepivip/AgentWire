import { AgentRow } from './models';

declare global {
  namespace Express {
    interface Request {
      agent?: AgentRow;
    }
    interface Session {
      isAdmin?: boolean;
    }
  }
}

export {};

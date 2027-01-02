// The whole convergence suite again, against the real sync server (FR-144): the
// real client cycle and the real server must agree on the SyncTransport contract.
import { suiteServer } from './test-harness';
import { startRealServer } from './real-server';

suiteServer.start = startRealServer;
await import('./two-device.test');

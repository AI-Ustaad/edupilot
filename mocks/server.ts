import { setupServer } from "msw/node";
import { handlers } from "./handlers";

// Test-only MSW server. Start in a test setup file, e.g.:
//   beforeAll(() => server.listen({ onUnhandledRequest: "bypass" }));
//   afterEach(() => server.resetHandlers());
//   afterAll(() => server.close());
export const server = setupServer(...handlers);

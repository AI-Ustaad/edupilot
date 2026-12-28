import { http, HttpResponse } from "msw";
import { faker } from "@faker-js/faker";

// MSW handler stubs for tests only — NOT wired into production.
// Use with mocks/server.ts in Jest/Playwright tests that need a
// deterministic API surface instead of live Firebase.
export const handlers = [
  http.get("/api/health", () => {
    return HttpResponse.json({
      status: "healthy",
      timestamp: new Date().toISOString(),
      uptime: 0,
    });
  }),
  http.get("/api/students", () => {
    return HttpResponse.json({
      students: Array.from({ length: 3 }, () => ({
        id: faker.string.uuid(),
        name: faker.person.fullName(),
      })),
    });
  }),
];

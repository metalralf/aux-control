/**
 * Runs SonarQube Community Build in a container that lives only for this check, scans the
 * repo and fails when the quality gate does. Needs Docker and the coverage reports:
 *   bun run test:coverage && bun run sonar            (add --keep to look around in it)
 */

import { randomBytes } from "node:crypto";
import { appendFileSync } from "node:fs";

const IMAGE = "sonarqube:26.12.0.136340-community";
const NAME = "aux-control-sonar";
const PORT = 9000;
const URL_ = `http://localhost:${PORT}`;
const PROJECT = "aux-control";
const GATE = "aux-control";
// About the whole code: a server that starts empty knows no older version to compare with.
const CONDITIONS = [
  ["software_quality_security_rating", "GT", "1"],
  ["software_quality_reliability_rating", "GT", "1"],
  ["software_quality_maintainability_rating", "GT", "1"],
  ["software_quality_blocker_issues", "GT", "0"],
  ["software_quality_high_issues", "GT", "0"],
  ["coverage", "LT", "80"],
  ["duplicated_lines_density", "GT", "3"],
];

const keep = process.argv.includes("--keep");
// Long enough, with every kind of character the server asks for.
const password = `Aa1!${randomBytes(18).toString("hex")}`;
let login = "admin:admin";

function run(command: string[], env: Record<string, string> = {}) {
  return Bun.spawnSync(command, { stdout: "inherit", stderr: "inherit", env: { ...process.env, ...env } }).exitCode;
}

async function api<T = Record<string, never>>(path: string, body?: Record<string, string>): Promise<T> {
  const response = await fetch(`${URL_}/api/${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Basic ${btoa(login)}` },
    body: body && new URLSearchParams(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${path.split("?")[0]}: ${response.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

async function start() {
  Bun.spawnSync(["docker", "rm", "-f", NAME]);
  // The search engine inside wants a kernel setting that a build machine may not have.
  const options = ["--name", NAME, "-p", `127.0.0.1:${PORT}:9000`, "-e", "SONAR_ES_BOOTSTRAP_CHECKS_DISABLE=true"];
  if (run(["docker", "run", "-d", ...options, IMAGE])) throw new Error("Docker did not start the server.");
  for (let i = 0; i < 90; i++) {
    const status = await api<{ status: string }>("system/status").catch(() => null);
    if (status?.status === "UP") return;
    await Bun.sleep(3000);
  }
  run(["docker", "logs", "--tail", "60", NAME]);
  throw new Error("The server did not start.");
}

async function prepare(): Promise<string> {
  await api("users/change_password", { login: "admin", previousPassword: "admin", password });
  login = `admin:${password}`;
  await api("projects/create", { project: PROJECT, name: PROJECT });
  await api("qualitygates/create", { name: GATE });
  for (const [metric, op, error] of CONDITIONS) {
    await api("qualitygates/create_condition", { gateName: GATE, metric, op, error });
  }
  await api("qualitygates/select", { gateName: GATE, projectKey: PROJECT });
  return (await api<{ token: string }>("user_tokens/generate", { name: "scan", type: "GLOBAL_ANALYSIS_TOKEN" })).token;
}

type Issue = { component: string; line?: number; message: string; rule: string; impacts?: { severity: string }[] };
type Gate = { projectStatus: { status: string; conditions: Record<string, string>[] } };

async function report(): Promise<boolean> {
  const { projectStatus } = await api<Gate>(`qualitygates/project_status?projectKey=${PROJECT}`);
  const { total, issues } = await api<{ total: number; issues: Issue[] }>(
    `issues/search?componentKeys=${PROJECT}&resolved=false&ps=500`,
  );
  const good = projectStatus.status === "OK";
  const lines = [
    `## SonarQube: ${good ? "passed" : "failed"}`,
    "",
    "| Condition | Value | Limit | |",
    "|---|---|---|---|",
    ...projectStatus.conditions.map(
      (c) => `| ${c.metricKey} | ${c.actualValue ?? "-"} | ${c.comparator} ${c.errorThreshold} | ${c.status} |`,
    ),
    "",
    `${total} open issues`,
    "",
    ...issues.map((i) => {
      const where = `${i.component.split(":")[1]}:${i.line ?? 1}`;
      return `- ${i.impacts?.map((x) => x.severity).join("/")} \`${where}\` ${i.message} (${i.rule})`;
    }),
  ];
  const text = `${lines.join("\n")}\n`;
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  return good;
}

let good = false;
try {
  await start();
  const token = await prepare();
  const scan = run(["node_modules/.bin/sonar-scanner-npm"], { SONAR_HOST_URL: URL_, SONAR_TOKEN: token });
  good = (await report()) && scan === 0;
} finally {
  if (keep) console.log(`${URL_}  admin / ${password}\nStop it: docker rm -f ${NAME}`);
  else Bun.spawnSync(["docker", "rm", "-f", NAME]);
}
process.exit(good ? 0 : 1);

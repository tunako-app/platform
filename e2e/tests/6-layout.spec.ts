// The frame of every app is the window: the document never scrolls, the Tunako bar, the app's own header and its
// sidebar stay where they are when the content scrolls, and nothing is cut on the right. One test per app, each
// opening its main pages at two desktop sizes (and the phone width, where only the "no sideways scroll" rule holds).
//
// Every defect of every page is collected before the test fails, so one run lists them all. Set LAYOUT_SHOTS=<dir>
// to get a screenshot (1440x900 and 1920x1080) of each page that has a defect (of every page with LAYOUT_SHOTS_ALL=1).
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import {
  type App,
  api,
  as,
  call,
  createEmployee,
  e2eDir,
  enrolLink,
  open,
  registerPasskey,
  run,
  setTeamRoles,
  tokenOf,
  waitForArrival,
} from './helpers';

const lena = {
  id: 'lena-layout',
  name: 'Lena Layout',
  email: `lena@${run.org}.test`,
  job: 'Testeuse',
  team: 'Mise en page',
};

/** Desktop and tablet sizes carry the whole rule, a phone only the one about the width of the document. */
const sizes = [
  { width: 1920, height: 1080, full: true },
  { width: 1440, height: 900, full: true },
  { width: 1280, height: 720, full: true },
  // A tablet, upright: the layouts that stack their columns.
  { width: 820, height: 1180, full: true },
  { width: 390, height: 844, full: false },
] as const;

interface Route {
  path: string;
  /** Text that shows the page has loaded, when the header being there is not enough. */
  ready?: string;
  /** The page's own header when it is not the app's (a document editor has its bar instead). */
  header?: string;
  /** Elements of the page that must be inside the window (a composer, an action bar). */
  inView?: string[];
}
interface AppLayout {
  app: App;
  who: 'admin' | 'employee';
  /** The app's own header and tabs, under the Tunako bar. */
  header: string;
  /** The sidebar of the app's pages, when they have one: it must stay put, and exist on every page unless `sidebarSometimes`. */
  sidebar?: string;
  sidebarSometimes?: boolean;
  /** Below this width the app hides its sidebar (a narrower layout has none to keep still). */
  sidebarFrom?: number;
  routes: Route[];
  /** Pages that need data this test makes first (their paths are only known then). */
  details?: (page: Page) => Promise<Route[]>;
}

const layouts: AppLayout[] = [
  {
    app: 'id',
    who: 'admin',
    header: '.id-sections',
    sidebar: '.id-side',
    routes: [
      { path: '/account/profile' },
      { path: '/account/security' },
      { path: '/account/devices' },
      { path: '/admin/users' },
      { path: '/admin/groups' },
      { path: '/admin/sources' },
      { path: '/admin/policies' },
      { path: '/admin/audit' },
    ],
    details: async () => [{ path: `/admin/users/${lena.id}`, ready: lena.name }],
  },
  {
    app: 'people',
    who: 'admin',
    header: '.pp-appbar',
    sidebar: '.pp-side',
    sidebarSometimes: true,
    routes: [
      { path: '/' },
      { path: '/orgchart' },
      { path: '/movements' },
      { path: '/leave' },
      { path: '/admin/teams' },
      { path: '/admin/import' },
    ],
    details: async (page) => {
      const employees = await api(await tokenOf(page, 'people'), 'people', '/api/employees');
      const list = Array.isArray(employees.body) ? employees.body : employees.body.items;
      return [{ path: `/people/${list[0].id}` }];
    },
  },
  {
    app: 'drive',
    who: 'admin',
    header: '.drv-appbar',
    sidebar: '.drv-side',
    sidebarFrom: 861,
    routes: [
      { path: '/' },
      { path: '/shared' },
      { path: '/recents' },
      { path: '/favorites' },
      { path: '/trash' },
      { path: '/admin' },
    ],
    details: async (page) => {
      // Enough files for the list to scroll, then the page of one of them.
      await open(page, 'drive');
      const files = Array.from({ length: 45 }, (_, i) => ({
        name: `mise-en-page-${i + 1}.txt`,
        mimeType: 'text/plain',
        buffer: Buffer.from(`Fichier ${i + 1}\n`),
      }));
      await page.getByLabel('Fichiers à téléverser').setInputFiles(files);
      await expect(page.getByRole('link', { name: 'mise-en-page-45.txt' })).toBeVisible();
      const href = await page
        .getByRole('link', { name: 'mise-en-page-1.txt', exact: true })
        .getAttribute('href');
      return [{ path: '/' }, { path: href as string }];
    },
  },
  {
    app: 'home',
    who: 'admin',
    header: '.home-subbar',
    routes: [
      { path: '/' },
      { path: '/search' },
      { path: '/settings/notifications' },
      { path: '/admin' },
      { path: '/admin/tiles' },
      { path: '/admin/audit' },
    ],
  },
  {
    app: 'chat',
    who: 'employee',
    header: '.ch-appbar',
    sidebar: '.ch-side',
    routes: [
      { path: '/' },
      { path: '/threads' },
      { path: '/search' },
      { path: '/settings' },
      { path: '/directory' },
    ],
    details: async (page) => {
      // A channel with enough messages to scroll: the page the owner looked at first.
      await open(page, 'chat');
      const token = await tokenOf(page, 'chat');
      const name = `mise-en-page-${Date.now().toString(36)}`;
      const channel = await call(token, 'chat', 'POST', '/api/channels', { name, visibility: 'public' });
      expect(channel.status, 'channel creation').toBeLessThan(300);
      for (let i = 1; i <= 60; i++) {
        await call(token, 'chat', 'POST', `/api/channels/${channel.body.id}/messages`, {
          text: `Message ${i} pour faire défiler la liste du canal, avec un texte assez long pour passer à la ligne.`,
        });
      }
      // Long unbreakable text, a code block and a wide table: what a real channel holds and a test channel does not.
      const long = `https://example.org/${'très-long-chemin-sans-espace/'.repeat(12)}`;
      for (const text of [
        long,
        `\`\`\`\n${'const ligne = "très longue ligne de code";'.repeat(12)}\n\`\`\``,
        `| a | b | c | d |\n|---|---|---|---|\n| ${long} | 2 | 3 | 4 |`,
      ]) {
        await call(token, 'chat', 'POST', `/api/channels/${channel.body.id}/messages`, { text });
      }
      return [{ path: `/c/${channel.body.id}`, ready: 'Message 60', inView: ['.ch-composer'] }];
    },
  },
  {
    app: 'mail',
    who: 'employee',
    header: '.ml-appbar',
    sidebar: '.ml-folders',
    sidebarSometimes: true,
    routes: [
      { path: '/' },
      { path: '/agenda' },
      { path: '/contacts' },
      { path: '/bookings' },
      { path: '/settings' },
    ],
  },
  {
    app: 'notes',
    who: 'employee',
    header: '.nt-appbar',
    sidebar: '.nt-side',
    sidebarSometimes: true,
    routes: [{ path: '/' }, { path: '/s/-' }, { path: '/mine' }, { path: '/trash' }, { path: '/search' }],
    details: async (page) => {
      await open(page, 'notes');
      const token = await tokenOf(page, 'notes');
      const spaces = await api(token, 'notes', '/api/spaces');
      const space = (Array.isArray(spaces.body) ? spaces.body : spaces.body.items)[0];
      // Long enough to scroll, with a table of contents in the right column.
      const markdown = Array.from(
        { length: 40 },
        (_, i) => `## Titre ${i + 1}\n\n${'Un paragraphe assez long pour occuper de la place. '.repeat(6)}`,
      ).join('\n\n');
      const created = await call(token, 'notes', 'POST', '/api/pages', {
        kind: 'page',
        spaceId: space.id,
        title: 'Page longue',
        markdown,
      });
      expect(created.status, 'page creation').toBeLessThan(300);
      return [{ path: `/p/${created.body.id}` }, { path: `/p/${created.body.id}/history` }];
    },
  },
  {
    app: 'tasks',
    who: 'employee',
    header: '.ts-appbar',
    sidebar: '.ts-side',
    sidebarFrom: 901,
    routes: [{ path: '/' }, { path: '/projects' }, { path: '/calendar' }, { path: '/templates' }],
    details: async (page) => {
      await open(page, 'tasks');
      const token = await tokenOf(page, 'tasks');
      const project = await call(token, 'tasks', 'POST', '/api/projects', {
        name: `Mise en page ${Date.now().toString(36)}`,
      });
      expect(project.status, 'project creation').toBeLessThan(300);
      return [{ path: `/projects/${project.body.id}` }];
    },
  },
  {
    app: 'crm',
    who: 'employee',
    header: '.cr-appbar',
    routes: [
      { path: '/' },
      { path: '/pipeline' },
      { path: '/opportunities' },
      { path: '/accounts' },
      { path: '/leads' },
      { path: '/reports' },
    ],
    details: async (page) => {
      await open(page, 'crm');
      const token = await tokenOf(page, 'crm');
      const account = await call(token, 'crm', 'POST', '/api/accounts', {
        name: `Société ${Date.now().toString(36)}`,
        ackDuplicates: true,
      });
      expect(account.status, 'account creation').toBeLessThan(300);
      return [{ path: `/accounts/${account.body.id}` }];
    },
  },
  {
    app: 'docs',
    who: 'employee',
    header: '.dc-appbar',
    routes: [{ path: '/' }, { path: '/recents' }, { path: '/shared' }, { path: '/templates' }],
    details: async (page) => {
      // The editor: the bar above the engine's frame must stay, and the frame must end inside the window.
      await open(page, 'docs');
      const token = await tokenOf(page, 'docs');
      const doc = await call(token, 'docs', 'POST', '/api/documents', {
        name: `Mise en page ${Date.now().toString(36)}`,
        kind: 'text',
      });
      expect(doc.status, 'document creation').toBeLessThan(300);
      return [{ path: `/doc/${doc.body.fileId ?? doc.body.id}`, header: '.dc-ebar' }];
    },
  },
  {
    app: 'sign',
    who: 'employee',
    header: '.sg-appbar',
    routes: [{ path: '/' }, { path: '/new' }],
  },
  {
    app: 'expenses',
    who: 'employee',
    header: '.ex-appbar',
    routes: [{ path: '/' }, { path: '/depenses/nouvelle' }, { path: '/notes' }],
  },
];

interface Box {
  top: number;
  left: number;
  right: number;
  bottom: number;
}
interface Measure {
  doc: { scrollWidth: number; scrollHeight: number; innerWidth: number; innerHeight: number };
  /** The page's own frame (`.tk-page`): it must end inside the window. */
  frame: Box | null;
  before: Record<string, Box | null>;
  after: Record<string, Box | null>;
  /** Children of the header that stick out of it on the right, or the header's own overflow. */
  headerOverflow: number;
  missing: Record<string, boolean>;
  inView: Record<string, Box | null>;
  scrolled: number;
  /** Ancestors of the content that hide what does not fit instead of scrolling it. */
  clipped: string[];
  mainBottom: number;
}

/** Measures the page, scrolls everything that can scroll to its end, measures the fixed parts again. */
function measure(page: Page, fixed: Record<string, string>, inView: string[]): Promise<Measure> {
  return page.evaluate(
    ({ fixed, inView }) => {
      const box = (el: Element | null): Box | null => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: r.top, left: r.left, right: r.right, bottom: r.bottom };
      };
      const first = (sel: string) =>
        [...document.querySelectorAll(sel)].find((e) => (e as HTMLElement).offsetParent !== null) ?? null;
      const boxes = () => Object.fromEntries(Object.entries(fixed).map(([k, s]) => [k, box(first(s))]));
      const de = document.scrollingElement as HTMLElement;
      const before = boxes();
      const header = first(fixed.header ?? '');
      let headerOverflow = 0;
      if (header) {
        const hr = header.getBoundingClientRect();
        headerOverflow = Math.max(0, header.scrollWidth - header.clientWidth);
        for (const child of header.querySelectorAll('*')) {
          headerOverflow = Math.max(
            headerOverflow,
            Math.ceil(child.getBoundingClientRect().right - hr.right),
          );
        }
      }
      const doc = {
        scrollWidth: de.scrollWidth,
        scrollHeight: de.scrollHeight,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
      };
      let scrolled = 0;
      for (const el of document.querySelectorAll('*')) {
        const s = getComputedStyle(el);
        if (!/(auto|scroll|overlay)/.test(s.overflowY) || el.scrollHeight <= el.clientHeight + 1) continue;
        el.scrollTop = el.scrollHeight;
        scrolled++;
      }
      window.scrollTo(0, de.scrollHeight);
      const after = boxes();
      const clipped: string[] = [];
      const main = document.querySelector('main');
      // The page's own root is left out: it may clip a visually hidden label placed against it, which is no content.
      for (let el = main; el && el !== document.documentElement; el = el.parentElement) {
        if (el.classList.contains('tk-page') || el.parentElement?.id === 'root') break;
        const y = getComputedStyle(el).overflowY;
        if ((y === 'hidden' || y === 'clip') && el.scrollHeight > el.clientHeight + 1) {
          clipped.push(`${el.tagName.toLowerCase()}.${el.className}`);
        }
      }
      return {
        mainBottom: main ? main.getBoundingClientRect().bottom : 0,
        clipped,
        doc,
        frame: box(document.querySelector('.tk-page')),
        before,
        after,
        headerOverflow,
        missing: Object.fromEntries(Object.entries(fixed).map(([k, s]) => [k, !first(s)])),
        inView: Object.fromEntries(inView.map((s) => [s, box(first(s))])),
        scrolled,
      };
    },
    { fixed, inView },
  );
}

function defectsOf(
  m: Measure,
  size: (typeof sizes)[number],
  fixed: Record<string, string>,
  sidebarSometimes = false,
  sidebarFrom = 0,
): string[] {
  const out: string[] = [];
  const { doc } = m;
  if (doc.scrollWidth > doc.innerWidth)
    out.push(`the document is wider than the window (${doc.scrollWidth} > ${doc.innerWidth})`);
  if (!size.full) return out;
  if (doc.scrollHeight > doc.innerHeight)
    out.push(`the document is taller than the window (${doc.scrollHeight} > ${doc.innerHeight})`);
  if (m.frame && m.frame.bottom > doc.innerHeight + 1)
    out.push(`the frame ends at ${Math.round(m.frame.bottom)}, below the window (${doc.innerHeight})`);
  for (const name of Object.keys(fixed)) {
    if (m.missing[name]) {
      if (name === 'sidebar' && (sidebarSometimes || size.width < sidebarFrom)) continue;
      out.push(`${name} (${fixed[name]}) not found`);
      continue;
    }
    const a = m.before[name];
    const b = m.after[name];
    if (a && b && (a.top !== b.top || a.left !== b.left)) {
      out.push(
        `${name} moved when the content scrolled (top ${Math.round(a.top)} to ${Math.round(b.top)}, left ${Math.round(a.left)} to ${Math.round(b.left)})`,
      );
    }
    if (a && a.right > doc.innerWidth + 0.5)
      out.push(`${name} is cut on the right (${Math.round(a.right)} > ${doc.innerWidth})`);
  }
  if (m.mainBottom > doc.innerHeight + 1)
    out.push(`the content ends at ${Math.round(m.mainBottom)}, below the window (${doc.innerHeight})`);
  for (const c of m.clipped) out.push(`content is cut, not scrolled, by ${c}`);
  if (m.headerOverflow > 0) out.push(`the header's content sticks out ${m.headerOverflow}px on the right`);
  for (const [sel, b] of Object.entries(m.inView)) {
    if (!b) out.push(`${sel} not found`);
    else if (b.bottom > doc.innerHeight + 0.5 || b.right > doc.innerWidth + 0.5 || b.top < 0)
      out.push(
        `${sel} is outside the window (bottom ${Math.round(b.bottom)}/${doc.innerHeight}, right ${Math.round(b.right)}/${doc.innerWidth})`,
      );
  }
  return out;
}

/** The parts of a page that must stay where they are: the bar, the header, the sidebar when the app has one. */
function fixedOf(layout: AppLayout, route: Route): Record<string, string> {
  const fixed: Record<string, string> = {
    bar: '[data-testid="tunako-bar"]',
    header: route.header ?? layout.header,
  };
  if (layout.sidebar) fixed.sidebar = layout.sidebar;
  return fixed;
}

test.describe('the frame is the window, only the content scrolls', () => {
  test.describe.configure({ timeout: 180_000 });
  // A test of its own, not a beforeAll: the arrival takes a while, and a worker restarted after a failure would redo it.
  test('setup: an employee with the roles of CRM and Sign', async ({ browser }) => {
    test.setTimeout(240_000);
    // Run again on a stack that is still up: the person exists already.
    if (existsSync(join(e2eDir, '.run', 'people', 'employee-layout.json'))) return;
    await as(browser, 'admin-layout', async ({ page }) => {
      await registerPasskey(page, enrolLink('admin'));
      await open(page, 'people', '/admin/teams');
      await page.getByLabel('Nouvelle équipe').fill(lena.team);
      await page.getByRole('button', { name: 'Créer l’équipe' }).click();
      await expect(page.getByText(lena.team, { exact: true }).first()).toBeVisible();
      await setTeamRoles(page, lena.team, [
        { app: 'crm', role: 'sales' },
        { app: 'sign', role: 'sender' },
      ]);
      await createEmployee(page, lena);
      await waitForArrival(page);
    });
    await as(browser, 'employee-layout', async ({ page }) => {
      await registerPasskey(page, enrolLink(lena.id));
    });
  });

  for (const layout of layouts) {
    test(layout.app, async ({ browser }) => {
      const key = layout.who === 'admin' ? 'admin-layout' : 'employee-layout';
      const defects: string[] = [];
      await as(browser, key, async ({ page }) => {
        const routes = [...layout.routes];
        if (layout.details) routes.push(...(await layout.details(page)));
        for (const size of sizes) {
          await page.setViewportSize({ width: size.width, height: size.height });
          for (const route of routes) {
            await open(page, layout.app, route.path);
            // A phone hides some headers (Home's): there the bar is what shows the page is up.
            const fixed = fixedOf(layout, route);
            const up = size.full ? fixed.header : '[data-testid="tunako-bar"]';
            await expect(
              page.locator(up).first(),
              `${layout.app}${route.path} at ${size.width}`,
            ).toBeVisible();
            if (route.ready) await expect(page.getByText(route.ready).first()).toBeVisible();
            // Lists and cards fill in a moment after the heading.
            await page.waitForTimeout(600);
            const found = defectsOf(
              await measure(page, fixed, route.inView ?? []),
              size,
              fixed,
              layout.sidebarSometimes,
              layout.sidebarFrom,
            );
            for (const d of found)
              defects.push(`${layout.app}${route.path} at ${size.width}x${size.height}: ${d}`);
            const dir = process.env.LAYOUT_SHOTS;
            if (
              (found.length || process.env.LAYOUT_SHOTS_ALL) &&
              dir &&
              (size.width === 1440 || size.width === 1920)
            ) {
              mkdirSync(dir, { recursive: true });
              await page.evaluate(() => {
                for (const el of document.querySelectorAll('*')) {
                  if (el.scrollTop) el.scrollTop = 0;
                }
                window.scrollTo(0, 0);
              });
              await page.screenshot({
                path: join(dir, `${layout.app}${route.path.replace(/\W+/g, '_')}-${size.width}.png`),
              });
            }
          }
        }
      });
      expect(defects, `${defects.length} layout defects`).toEqual([]);
    });
  }
});

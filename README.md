# Hemmafix

Familjens att-göra-lista. Logga in med Google, lägg in hemmets våningar, rum och sysslor –
fördefinierade eller egna, återkommande eller engångs – tilldela dem till någon i
familjen och bocka av. En återkommande syssla kommer tillbaka ett intervall efter att
den gjordes. En vuxen kan skjuta upp en syssla till en senare dag, och en återkommande
syssla räknar då vidare från när den blir gjord. Listan uppdateras i realtid på allas
enheter och kan installeras som app på mobilen (PWA).

## Stack

Next.js 16 (App Router, TypeScript) · PostgreSQL 17 · Drizzle ORM ·
Better Auth (Google) · Tailwind CSS + shadcn/ui · Zod · Vitest ·
Docker, driftat via [rmstdope-infra](https://github.com/rmstdope/rmstdope-infra).

## Kom igång lokalt

```sh
pnpm install
cp .env.example .env            # fyll i BETTER_AUTH_SECRET, Google-nycklar, ALLOWED_EMAILS

# Postgres (med Docker Compose-pluginen):
docker compose -f docker-compose.dev.yml up -d
# ...eller utan:
docker run -d --name hemmafix-db -p 5432:5432 \
  -e POSTGRES_USER=hemmafix -e POSTGRES_PASSWORD=hemmafix -e POSTGRES_DB=hemmafix \
  -v hemmafix-pgdata-dev:/var/lib/postgresql/data postgres:17-alpine

pnpm db:migrate
pnpm dev                        # http://localhost:3000
```

### Google OAuth

Skapa en OAuth-klient av typen *Web application* i Google Cloud Console
(APIs & Services → Credentials) med dessa redirect-URI:er:

- `http://localhost:3000/api/auth/callback/google`
- `https://hemmafix.rmstdope.eu/api/auth/callback/google`

**Kalendern** läser Googles familjekalender med varje persons eget konto, och kräver
i samma Google Cloud-projekt:

- att **Google Calendar API** är aktiverat (APIs & Services → Library),
- att behörigheterna `https://www.googleapis.com/auth/calendar.readonly` och
  `https://www.googleapis.com/auth/calendar.events` finns på samtyckesskärmen
  (Google Auth Platform → Data Access),
- att appen är publicerad (*In production*): i läget *Testing* slutar åtkomsten gälla
  efter sju dagar, och var och en får ge den igen. Utan Googles verifiering visar
  Google en varning första gången, som går att klicka sig förbi.

Alla i hemmet kan lägga till händelser, som skapas med deras eget Google-konto.
Den som har skapat en händelse kan ändra och ta bort den; ingen annan. Google
mejlar gästerna om varje sådan ändring. Händelserna sparas inte; en öppen sida frågar Google igen var 15:e sekund. Åtkomsten tas tillbaka i Google-kontot (Säkerhet → anslutningar till
tredje part), och då ber Hemmafix om den på nytt. Googles token sparas krypterade med
`BETTER_AUTH_SECRET`; byts den får var och en ge åtkomsten igen.

## Claude och andra appar (MCP)

Hemmafix har en MCP-server på `https://hemmafix.rmstdope.eu/mcp` (lokalt
`<BETTER_AUTH_URL>/mcp`, normalt `http://localhost:3000/mcp`), med transporten
*Streamable HTTP* och inloggning med OAuth 2.1. Genom den kan en ansluten app göra det en
vuxen gör i appen: läsa, skapa, tilldela och bocka av uppgifter, ändra rutiner, hemmet,
våningar och rum och familjens roller, och se vad som är gjort. Svaren kommer på svenska.
Inga nycklar behöver delas ut och inget behöver ställas in på servern: appen registrerar
sig själv (dynamiskt eller med ett metadatadokument), och personen loggar in med Google
och godkänner.

**Claude (claude.ai och skrivbordsappen):** *Settings → Connectors → Add custom connector*,
ange adressen ovan och lämna OAuth-fälten tomma. Välj *Connect*, så öppnar Hemmafix sin
inloggning och godkännandesida. En connector som lagts till syns även i mobilappen.

**Claude Code:**

```sh
claude mcp add --transport http hemmafix https://hemmafix.rmstdope.eu/mcp
# mot utvecklingsservern:
claude mcp add --transport http hemmafix-lokal http://localhost:3000/mcp
```

Kör sedan `/mcp` i Claude Code och välj *Authenticate* på servern.

Godkännandesidan visar vad appen får göra och frågar varje gång; den varnar när appen
skickar tillbaka till en annan adress än claude.ai eller den egna datorn. Bara **vuxna**
vars adress står i `ALLOWED_EMAILS` kan ansluta en app. Det kontrolleras vid varje anrop,
så den som tas bort ur listan eller blir barn kan inte längre använda en app som redan är
ansluten. Var och en ser sina anslutna appar under *Hemmet → Anslutna appar*; att koppla
från en app där stoppar den direkt.

Lokalt går servern att prova med [MCP Inspector](https://github.com/modelcontextprotocol/inspector):
`npx -y @modelcontextprotocol/inspector@2.13.0`, transport *Streamable HTTP*, adressen
`http://localhost:3000/mcp` och dess OAuth-flöde. Har databasen nollställts svarar en sparad
anslutning `invalid_client`; välj då *Clear stored OAuth state* på den.

## Behörighet

Bara verifierade Google-adresser i `ALLOWED_EMAILS` kan logga in. Första
personen som loggar in skapar hushållet (`HOUSEHOLD_NAME`) och blir **vuxen**;
övriga blir **barn** tills en vuxen ändrar det under *Hemmet* (kugghjulet). Vuxna
ändrar hemmet, rummen och uppgifterna; barn bockar av och ser vad de gjort. Reglerna
finns på ett ställe, `src/lib/permissions.ts`, och kontrolleras på servern i varje
action. Hemmet har alltid minst en vuxen. Datamodellen stöder flera hushåll – inbjudningar
ersätter listan längre fram.

**Privata listor:** en lista kan göras privat. Då ser bara den som gjort den, och de
hen delar den med, listan – vuxna inräknade. Bara den som gjort den ändrar vem som ser
den och tar bort den. Versioner av appen från före privata listor visar dem för hela
hemmet, så rulla inte tillbaka förbi den versionen för hand.

**Ta bort någons åtkomst:** ta bort adressen ur `ALLOWED_EMAILS` och starta om
appen. Listan kontrolleras vid varje anrop, så personen blir utloggad direkt.
Hen syns fortfarande som medlem (och kan ha uppgifter tilldelade) tills
medlemskapet tas bort i databasen:

```sql
delete from membership where user_id = (select id from "user" where email = 'adress@example.com');
```

## Tester

Fyra nivåer, alla körs i CI på varje PR och måste passera innan något publiceras. Undantaget är
en ändring som bara rör `docs/`, `.cerebro/requirements.md` eller `.cerebro/test-architecture.md`:
se [deploy/README.md](deploy/README.md).

- **Enhetstester** (`src/**/*.test.ts`): ren logik, ingen databas.
- **Repokontroller** (`test/repo/**/*.test.ts`): det som håller ihop bygge och driftsättning:
  `scripts/ci-needed.sh`, de fel i CI-flödet som annars inte skulle märkas och att
  Node-versionen är densamma överallt.
- **Integrationstester** (`src/**/*.int.test.ts`): serverkod mot en riktig Postgres,
  inklusive inloggningskrokarna i `src/server/auth.ts`. Varje testfil får en egen
  nymigrerad databas (kopierad från en mall), så filerna kör parallellt utan att se
  varandras rader.
- **End-to-end** (`e2e/`, Playwright): produktionsbygget i Chromium, i mobil- och
  desktopformat. Varje worker får en egen server, databas och engångshemlighet, så test
  som körs samtidigt delar ingenting. Testerna loggar in utan Google via Better Auths `test-utils`-plugin,
  som bara finns i testprocessen: det skriver en riktig session och signerar cookien med
  samma hemlighet. Appen har alltså ingen testinloggning som kan råka vara påslagen.
  I CI delas sviten i fyra delar som körs samtidigt på var sin maskin, två test åt gången i
  varje (se [deploy/README.md](deploy/README.md)); lokalt körs den i ett stycke, ett test åt
  gången om inte `E2E_WORKERS` säger annat (använd den, inte `--workers`). Delningen går test
  för test, så ett test får inte bygga på att ett annat har körts före det (en fil som måste
  hållas ihop anger `mode: "serial"`). Ett test som bockar av något och sedan klickar vidare
  loggar in med `logInWithChestTaken`, annars lägger sig dagens kista över sidan.
  Ett test märkt `RUN_ONCE` (`e2e/support/tags.ts`) körs bara i mobilformat: ett som själv
  sätter sin fönsterstorlek innan det laddar något eller inte laddar någon sida, eller ett vars
  utfall fönsterstorleken inte kan ändra (serverregler, myntberäkning, historik), vilket kräver
  navigatörens godkännande. Tester av layout, sidhuvud, menyer, pekskärm och smala skärmar körs i
  båda formaten.

Integration och e2e skapar databaser på servern i `TEST_DATABASE_URL` (annars
`DATABASE_URL`), bara på localhost om man inte sätter `ALLOW_REMOTE_TEST_DB=1`. De rör
bara databaser som börjar på `hemmafix_test_`. Varje körning har egna namn, så två
körningar samtidigt stör inte varandra, och databaser som en avbruten körning lämnat
efter sig städas bort vid nästa körning. Lokalt räcker dev-databasen från *Kom igång*.
Första gången: `pnpm exec playwright install chromium`.

## Migreringar

Appen är registrerad med `migration_policy: backward-compatible` (`deploy/runtime/app.json`):
en release som inte blir frisk rullas tillbaka till förra imagen, men migreringar backas
aldrig. Varje migrering måste därför fungera även med **förra** versionens kod. Lägg till
kolumner som nullable eller med default (eller med en trigger som fyller i dem, som
`room_default_floor` gjorde i `0004`), och ta bort eller gör om kolumner först i en senare
release när ingen kod längre använder dem. Ett sådant hjälpmedel kan tas bort när produktion
kör releasen som införde det, för då är det den en tillbakarullning hamnar på (`0005` tog
bort triggern). Testa det i
`src/db/migrations.int.test.ts`. Där testas alltid den senaste migreringen (alla, om en pull
request lägger till flera). Den pull request som lägger till nästa tar bort de tidigare
testerna, även de för omformad data, men bara för migreringar som körs i produktion; övriga
blir kvar. Destruktiva ändringar är planerat underhåll med en databasdump först, inte en vanlig release.

## Skript

| Kommando | Vad |
|---|---|
| `pnpm dev` | Utvecklingsserver |
| `pnpm build` | Produktionsbygge (standalone) |
| `pnpm test` | Enhetstester (Vitest) |
| `pnpm test:repo` | Repokontroller (se *Tester*) |
| `pnpm test:int` | Integrationstester mot Postgres (se *Tester*) |
| `pnpm test:e2e` | End-to-end-tester mot det senaste bygget |
| `pnpm e2e` | Bygg och kör end-to-end-testerna |
| `pnpm lint` / `pnpm typecheck` | ESLint / TypeScript |
| `pnpm db:generate` | Skapa migrering från `src/db/schema.ts` |
| `pnpm db:migrate` | Kör migreringar |
| `pnpm db:studio` | Drizzle Studio |

## Struktur

```
src/
  app/            sidor, server actions (actions.ts), API-routes
    api/auth/     Better Auth
    api/events/   Server-Sent Events för realtid (Postgres LISTEN/NOTIFY)
    mcp/          MCP-servern (se *Claude och andra appar*)
    healthz/      hälsokontroll (kollar databasen)
    release.json/ release-identitet för rmstdope-infra
  components/     UI-komponenter (ui/ = shadcn)
  db/             Drizzle-schema och klient
  lib/            ren logik (validering, datum, allowlist) + tester
  server/         auth, data access layer, frågor
drizzle/          SQL-migreringar
scripts/          migrate.ts – körs vid containerstart
```

## Utveckling med Cerebro

Arbetet planeras och byggs av en flotta AI-agenter, [Cerebro](https://github.com/rmstdope/cerebro),
monterad som submodul i `.cerebro/cerebro`. Projektets deklarationer ligger bredvid:
`.cerebro/project.conf` (grindar och portar; en producent mergar själv när granskningen är klar
och CI är grön, och varje merge driftsätter), `roster.conf` (agenterna), `agents.conf` (modeller) och `traps.md` (lärdomar).
Agenternas instruktioner står i `CLAUDE.md`. Arbetet spåras som beads (`bd`, prefix `hf`).

```sh
git submodule update --init --recursive
bd bootstrap                         # en gång per klon; sedan bd dolt pull / bd dolt push
.cerebro/cerebro/scripts/cerebro-tui # flottvyn
```

Nyare Cerebro: `git submodule update --remote --merge .cerebro/cerebro`.

## Drift

Se [deploy/README.md](deploy/README.md) för CI, app-paketet till rmstdope-infra,
hemligheter och kommandona för att registrera och deploya.

Imagen (`Dockerfile`) kör migreringar vid start och lyssnar på port 8080 med
`/healthz` och `/release.json` enligt rmstdope-infras applikationskontrakt.
Sätt `GIT_SHA` som build-arg. Migreringar måste vara bakåtkompatibla
(`migration_policy: backward-compatible`).

Bygget behöver varken hemligheter eller databas. Better Auth loggar då
varningar om saknad hemlighet och bas-URL – det är väntat. I drift vägrar
den starta utan `BETTER_AUTH_SECRET`.

Vid SIGTERM stängs öppna realtidsströmmar så att containern avslutas direkt;
webbläsarna ansluter om automatiskt.

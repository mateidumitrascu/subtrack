# BE4 — Analytics, Budget & Smart Recommendations

Implementare pentru branch-ul `feature/be4-analytics`, pornind de la snapshot-ul
`dev-backend` (6ec2d37375a1489ac5a1d7cf3cd1ebd4194077b9).

## 1. Instalare si integrare

Arhiva de livrare contine numai fisiere noi. Extrage continutul in radacina
repository-ului `subtrack` (acolo unde exista `package.json`). Nu suprascrie
fisiere existente. Pastreaza `.env` local, ignorat de Git.

Pentru integrarea API-urilor reale, adauga in `backend/src/index.ts`:

```ts
import { be4Router } from './be4/index.ts'
```

langa celelalte importuri, apoi imediat dupa inregistrarea rutelor existente
`app.use('/api/notifications', notificationsRouter)` si inainte de error handler:

```ts
app.use('/api', be4Router)
```

Nu modifica `startScheduler()`, autentificarea, rutele celorlalti sau frontend-ul.
Nu sunt necesare pachete noi. Ruleaza din radacina repository-ului, cu Node 24:

```powershell
npm run typecheck -w backend
npm exec -w backend -- vitest run test/be4.test.ts
```

Aceste teste nu contacteaza Supabase. Testele HTTP injecteaza un store in memorie
si un middleware de autentificare de test, separat de `requireUser` din productie.

## 2. Demo HTTP local (fara Supabase)

```powershell
node backend/test/be4-demo.ts
```

Serverul demo asculta exclusiv pe `127.0.0.1:3001`. Nu porneste scheduler-ul, nu
incarca `.env`, nu contacteaza Supabase si nu verifica JWT. Datele sunt fictive,
fixate la 2026-12-09; modificarile se pierd la repornire. Nu folosi demo-ul ca
server de productie, nu il expune in retea si nu trimite date reale in el.

Exemple de verificare dintr-un al doilea terminal PowerShell:

```powershell
Invoke-RestMethod 'http://127.0.0.1:3001/api/analytics/overview'
Invoke-RestMethod 'http://127.0.0.1:3001/api/analytics/monthly?months=6' | ConvertTo-Json -Depth 10
Invoke-RestMethod 'http://127.0.0.1:3001/api/recommendations' | ConvertTo-Json -Depth 15
Invoke-RestMethod 'http://127.0.0.1:3001/api/analytics/budget' -Method Patch -ContentType 'application/json' -Body '{"amount":200,"currency":"RON"}'
```

Rezultate asteptate pentru fixture-ul initial (nu date reale):

- cost lunar echivalent: 120 RON; anual: 1440 RON; 3 abonamente active;
- categoria `video`: 75 RON/luna, 62.5% din total;
- buget: 100 RON, depasit cu 20 RON, utilizare 120%;
- Netflix: pret 40 -> 50 RON, +25%, impact anual +120 RON;
- economii potentiale: 25 RON/luna (HBO Max), 7.5 RON/luna (plan anual Software);
  total 32.5 RON/luna / 390 RON/an;
- istoric iulie-septembrie: 110 RON/luna; octombrie-decembrie: 120 RON/luna;
  decembrie: 95 RON scadente pana la data de referinta, 25 RON programate.

## 3. Baza de date reala

**Nu aplica migrari pe baza comuna fara acordul echipei.**

Migrarea `supabase/migrations/20261209210000_be4_budget_and_annual_offers.sql`
este aditiva: introduce `monthly_budget` si `budget_currency` in `profiles`,
plus tabela `be4_annual_offers` cu RLS si cheie externa compusa
`(subscription_id, user_id)` catre abonamentul aceluiasi utilizator. Nu sterge
sau rescrie date existente. Verificati ordinea migrarilor in branch-ul comun
inainte de aplicare. Daca generati tipuri Supabase, regenerati-le dupa migrare.

Cand conexiunea Supabase este refacuta, proprietarul proiectului trebuie sa
aplice migrarea in mediul de dezvoltare, conform procedurii echipei. Rutele de
citire pot functiona si pe schema initiala; raspunsurile de buget si recomandari
indica daca noile functionalitati de persistenta sunt disponibile. Operatiile
de scriere BE4 raspund cu 503 daca lipseste migrarea respectiva.

Pornire reala (cu `.env` valid si scheduler-ul existent):

```powershell
npm run dev:backend
```

API de productie/dezvoltare: `http://localhost:3000/api`.
Toate rutele BE4 folosesc middleware-ul existent `requireUser` si clientul
`req.db` cu token-ul utilizatorului. Nu folosesc `adminClient`. Este necesar un
JWT valid din Supabase Auth, nu cheia publicabila in locul JWT-ului.
Verificati ulterior cu doua conturi de test distincte: fiecare vede doar
propriile date, nu poate modifica bugetul celuilalt si nu poate crea o oferta
pentru abonamentul celuilalt. Testati cu date de test, nu conturi reale.

## 4. Contract API pentru frontend

Base URL real: `http://localhost:3000/api`.
Header: `Authorization: Bearer <access_token>`; pentru JSON, si
`Content-Type: application/json`. In demo local, base URL este
`http://127.0.0.1:3001/api` si token-ul nu este necesar.

| Method | Path (relativ la /api) | Raspuns |
| --- | --- | --- |
| GET | `/analytics/overview` | Totaluri normalizate, buget, economii, scor |
| GET | `/analytics/monthly?months=6` | Serie lunara, comparatii, valori scadente/programate |
| GET | `/analytics/by-category` | Cost lunar/anual, count, share, percentage |
| GET | `/analytics/trends?months=12` | Serie lunara + totaluri + serie anuala pe 3 ani |
| GET | `/analytics/price-changes` | Modificari de pret, procent, impact anual |
| GET | `/analytics/budget` | Buget, cheltuieli, ramas, depasire, procent |
| PATCH | `/analytics/budget` | Seteaza sau elimina bugetul; returneaza noul rezumat |
| GET | `/analytics/efficiency` | Scor 0–100 si criterii explicabile |
| GET | `/recommendations` | Recomandari, oferte anuale si economii potentiale |
| PUT | `/recommendations/annual-offers/:subscriptionId` | Salveaza oferta anuala pentru acelasi plan |
| DELETE | `/recommendations/annual-offers/:subscriptionId` | Elimina oferta (204) |

`months` accepta 6 sau 12, implicit 12. Parametri nevalizi: HTTP 400.
Token lipsa/invalid: HTTP 401 (real). Abonament inexistent/al altui utilizator:
HTTP 404 la operatii de oferta. Migrare lipsa: HTTP 503 la scriere. Alte erori
DB sunt preluate de error handler-ul existent.

### Overview

Exemplu pentru fixture (campurile `budget` si `efficiency` sunt obiectele
complete descrise mai jos):

```json
{
  "currency": "RON",
  "asOf": "2026-12-09",
  "monthlyCost": 120,
  "yearlyCost": 1440,
  "activeSubscriptions": 3,
  "trialSubscriptions": 0,
  "extraMonthlyAfterTrials": 0,
  "potentialMonthlySavings": 32.5,
  "potentialYearlySavings": 390
}
```

### Monthly / trends

`monthly` returneaza `{ currency, asOf, comparisonBasis, months }`.
Un element din `months`:

```json
{
  "month": "2026-10",
  "start": "2026-10-01",
  "paid": 120,
  "scheduled": 0,
  "total": 120,
  "previousMonthTotal": 110,
  "difference": 10,
  "percentageChange": 9.09,
  "isCurrentMonth": false
}
```

`comparisonBasis` este `calendar_month_total`. Luna curenta include plati
programate, nu doar cele scadente. Daca luna precedenta are total 0 si luna
curenta are total pozitiv, `percentageChange` este `null`, nu infinit; daca
ambele sunt 0, este 0.

`trends` include in plus `totalPaid`, `totalScheduled` si `years`, cu elemente
`{ year, start, paid, scheduled, total }`. `year` este un string cu patru cifre.

### By category

`{ currency, categories }`. Un element:

```json
{"category":"video","monthly":75,"count":2,"share":0.625,"yearly":900,"percentage":62.5}
```

`share` este raportul 0–1 pentru compatibilitate cu shared; `percentage` este
0–100. `count` numara abonamentele cu cost lunar pozitiv din categoria respectiva.

### Price changes

`{ currency, changes }`. Fiecare schimbare pastreaza campurile din `PriceChange`
(`sub`, `from`, `to`, `pct`, `cycle`, `yearlyImpact`), plus `date` ca string
`yyyy-MM-dd`, `percentageChange`, `direction` (`increase`/`decrease`) si
`priceCurrency`. `pct` este raportul (0.25), `percentageChange` este procentul
(25). `from` si `to` sunt in moneda abonamentului, `yearlyImpact` in moneda de
baza. Schimbarile de plan si trecerile de la pret 0 sunt excluse conform regulii
existente din `shared`; trialurile sunt tratate separat. Modificarile viitoare
nu sunt raportate ca scumpiri deja survenite.

### Budget

```json
{
  "currency":"RON",
  "configured":true,
  "available":true,
  "originalBudget":{"amount":100,"currency":"RON"},
  "monthlyBudget":100,
  "monthlyCost":120,
  "remaining":0,
  "exceededBy":20,
  "usedPercentage":120,
  "overBudget":true
}
```

`PATCH /analytics/budget` body: `{"amount":200,"currency":"RON"}` sau
`{"amount":null}` pentru eliminare. Suma este nenegativa, max. 2 zecimale;
monede acceptate: RON, EUR, USD. Bugetul isi pastreaza moneda initiala cand
utilizatorul schimba moneda de afisare; conversia foloseste ratele din profil.
Daca nu exista buget, valorile care depind de el sunt `null`.
Daca bugetul este zero, `usedPercentage` este `null`, dar `overBudget` si
`exceededBy` raman relevante. `available:false` indica migrare lipsa.

### Recommendations

Raspuns: `{ currency, asOf, annualOffersAvailable, potentialMonthlySavings,
potentialYearlySavings, annualOffers, recommendations }`.
Fiecare recomandare pastreaza structura `Recommendation` din shared (`id`,
`kind`, `sub`, `keep?`, `group?`, `action`, `date?`, `pct?`, `monthlySavings`),
plus `yearlySavings` si `source` (`rule_based` sau `user_entered_same_plan`).
Datele calendaristice sunt stringuri `yyyy-MM-dd` in JSON, nu instante Date.
Converteste-le cu `fromISO` din shared daca refolosesti componentele existente.
Pentru duplicate identice din afara grupurilor catalogului, `group` poate lipsi;
afiseaza un mesaj generic de abonamente similare, nu grupul implicit `music`
din componenta frontend actuala.

Reguli: trial care expira in 14 zile, servicii din acelasi grup de suprapunere
(video/music/cloud), duplicate ale aceluiasi serviciu sau nume custom identic,
utilizare rara, oferta anuala introdusa de utilizator pentru acelasi plan.
Nu tratam toate abonamentele dintr-o categorie ca redundante.

Catalogul existent este explicit demonstrativ. Nu generam sugestii student,
downgrade sau annual pe baza preturilor fictive ale catalogului. Pentru a adauga
o oferta reala furnizata de utilizator, de exemplu 450 RON/an:

`PUT /recommendations/annual-offers/<subscriptionId>`

```json
{"amount":450,"currency":"RON","samePlan":true}
```

Utilizatorul confirma ca este acelasi plan, nu un serviciu/tier diferit.
Backend-ul memoreaza planul curent al abonamentului. Daca acesta se schimba,
oferta veche nu mai este utilizata. Pentru costul curent de 45 RON/luna,
economia estimata este 540 - 450 = 90 RON/an.
In demo ID-ul este `software-demo`; in productie ID-ul este UUID-ul abonamentului.
`DELETE` elimina oferta. Nu se modifica abonamentul automat. Ofertele nu sunt
verificate independent; eticheta `user_entered_same_plan` trebuie pastrata.
`annualOffersAvailable:false` indica migrare lipsa.

Recomandarile deja respinse sunt filtrate dupa `dismissed_recommendations`.
Economia totala este o limita superioara estimata, calculata cu
`potentialSavings` (maxim o recomandare per abonament). Nu este o promisiune de
economii: preferintele utilizatorului, preturile si cursurile pot varia.

### Financial Efficiency Score

Scor euristic 0–100, nu evaluare financiara standardizata. Este propunerea BE4.
`{ score, applicableWeight, criteria: [{ key, weight, applicable, points }] }`.
Ponderi: buget 30, utilizare 25, redundanta 20, optimizare 15, trialuri 10.
Fiecare criteriu are raport intre 0 si 1:

- buget: `min(1, buget/cost lunar)` (1 daca nu exista cost);
- utilizare: `1 - cost abonamente rar utilizate/cost lunar`;
- redundanta: `1 - cost duplicat/cost lunar`;
- optimizare: `1 - economii lunare din oferte anuale/cost lunar`;
- trialuri: `1 - trialuri platite in urmatoarele 14 zile/trialuri active`.

Rapoartele sunt limitate la [0,1]. Criteriile fara date aplicabile se exclud
(de exemplu buget neconfigurat, lipsa trialurilor sau lipsa ofertelor anuale).
Scorul = `round(100 * suma puncte / suma ponderi aplicabile)`. Daca niciun
criteriu nu se aplica, scorul este `null`. Respingerea unei recomandari nu
imbunatateste automat scorul: acesta analizeaza situatia de baza.

## 5. Exemplu TypeScript pentru frontend

Integrarea trebuie adaptata la clientul de autentificare al echipei. Exemplul
primeste access token-ul din sesiunea Supabase a utilizatorului:

```ts
async function getAnalytics(accessToken: string) {
  const response = await fetch('http://localhost:3000/api/analytics/overview', {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!response.ok) throw new Error(`Analytics request failed: ${response.status}`)
  return response.json()
}
```

Paginile `Dashboard`, `Statistics`, `Savings`, `PriceChanges`, `Settings` pot
consuma aceste rute. Pentru grafice, adapteaza `start`/`date` la tipurile Date
folosind `fromISO`. Nu folosi `new Date('yyyy-MM-dd')` pentru date calendaristice
locale. Frontend-ul nu trebuie sa contina cheia secreta Supabase.

## 6. Arhitectura si limitari

`service.ts`: calcule pure, reutilizeaza `shared/src/analytics.ts`,
`schedule.ts`, `money.ts`, `recommendations.ts`, plus logica noua BE4.
`router.ts`: REST, validare, contract, store injectabil.
`supabase-store.ts`: citeste `get_subscriptions()`, profilul, catalogul,
recomandarile respinse si ofertele anuale, prin clientul autentificat.
`index.ts` (in folderul be4): conecteaza rutele la autentificarea reala.
`backend/test/be4-*`: date fictive, demo local, teste de calcule si HTTP.

Costul lunar este run-rate normalizat (weekly = 52/12, monthly = 1,
quarterly = 1/3, yearly = 1/12), bazat pe urmatoarea plata calculata de shared.
Costul anual este run-rate x12, nu suma efectiv debitata intr-un an.
Istoricul foloseste datele de plata, segmentele, pretul aplicabil la data fiecarei
plati, anularile si pauzele din domeniul existent. Pastreaza istoricul abonamentelor
anulate daca acestea raman in DB. Stergerea definitiva elimina istoricul.
Cursurile sunt ratele curente din profil, nu rate istorice. `paid` inseamna
scadent pana la data de referinta, nu tranzactie bancara confirmata. Comparatiile
lunare includ costurile programate din luna curenta. Operatiile citesc datele
necesare in mai multe query-uri; nu sunt un snapshot tranzactional unic.

Status verificare: implementarea este bazata pe arhiva sursa, dar executarea
testelor cu dependintele originale trebuie facuta local. Integrarea live JWT,
RLS si migrarea SQL trebuie verificate cand Supabase este accesibil. Nu exista
modificari aplicate la baza de date a echipei din aceasta livrare.

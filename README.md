# Campus Food

Campus Food lets students order from the campus food stalls ahead of time. They choose a stall and their food, pick a pickup time today, and pay with GCash or cash. Stall owners get a live order queue, their menu and sales reports, and the cafeteria office watches every stall. Students stop queuing during short breaks, and stalls stop overselling.

**Live site:** https://campus-food-webapp.onrender.com (free plan: the first visit after 15 idle minutes takes about a minute to wake up)

**Stack:** HTML5, CSS3 and vanilla JavaScript (ES modules, `fetch`), an ASP.NET Core 10 Web API in C#, Entity Framework Core 10 (Database-First, Npgsql), PostgreSQL (Supabase).

## Architecture

```
 Browser (HTML / CSS / JavaScript)          ASP.NET Core Web API (C#)                PostgreSQL
 ─────────────────────────────────          ─────────────────────────                ──────────
 index.html + js/app.js (router)             Controllers  /api/...                     schema campus_food
 js/pages: customer, vendor, admin   fetch   ├─ Auth, Account      cookie login      tables, CHECKs, FKs
 js/ui.js: icons, cards, tickets   ───────►  ├─ Stalls, Pages      LINQ + views ────► triggers (rules, audit)
 js/core.js: one fetch() wrapper   ◄───────  ├─ Cart, Vendor       EF CRUD      EF   stored procedures
 JSON in, JSON out, status codes     JSON    ├─ Orders, StaffOrders procedures  Core (checkout, payments,
                                             └─ StallOwner, Admin  procedures +      order status, reports)
                                             CampusFoodContext (DbContext)        views
```

- The frontend is one HTML page. `js/app.js` reads the address (`/stall/6`, `/vendor/sales`...) with the History API and draws the matching page, so the page never reloads. Every action is a `fetch()` call to `/api/...`, and the live screens (order tracking, the stall's queue) refresh by themselves.
- The API uses **EF Core** for reads (LINQ: `Where`, `Select`, `ToListAsync`, `FirstOrDefaultAsync`) and simple writes: cart lines, and the stall's menu items (`Add`, `Update`, `Remove`, `SaveChangesAsync`).
- Writes that lock rows and move stock or money call the database's **stored procedures** through EF Core's connection: checkout, GCash payment, order status, cash collection, cancel, pausing a stall, servings and photos. The database enforces the rules for every client, so two students can never buy the last serving.
- Reports and page data come from the database's **views** (sales per day, best sellers, peak hours, no-shows, audit trail), read with parameterized SQL on the same connection.
- The API connects as `app_api`, a database account that has only the privileges this API needs ([database/app_api.sql](database/app_api.sql)).

## Features

| Customer | Stall owner | Cafeteria office (admin) |
|---|---|---|
| Browse and search stalls and dishes by category | Live order queue that refreshes itself, with sound alerts | Sales dashboard: per day, per stall, peak hours, top items |
| Stall menus with photos and servings left | Confirm GCash payments, mark orders Preparing, Ready, Picked up | Live orders of every stall, with the same actions |
| Cart: add, change quantity, remove | Collect cash and see the change, mark no-shows, cancel | Open or close any stall |
| Checkout per stall with a pickup time and GCash or cash | Pause new orders, open or close the stall | Customers: unclaimed orders, lift the cash penalty |
| Pay with GCash (QR code + reference number + screenshot) | Menu: add, edit, photos, servings, sold out, hide | Audit log of every change, written by triggers |
| Track the order live, cancel while Pending, order history | Order history and sales reports with CSV export | CSV export |
| Account page and password change | Stall settings: hours, limits, GCash number and QR code | |

## REST API

Every answer is JSON. Errors always look like `{ "error": "message for the user" }`.

| Method | Endpoint | Who | Success | Errors |
|---|---|---|---|---|
| POST | `/api/auth/login` | anyone | 200 user | 400, 401, 403, 429 |
| POST | `/api/auth/register` | anyone | 201 | 400, 409 |
| POST | `/api/auth/logout` | anyone | 204 | |
| GET | `/api/auth/me` | anyone | 200 user, or 204 (no content) when not logged in | |
| GET | `/api/stalls` | anyone | 200 list | |
| GET | `/api/stalls/{id}` | anyone | 200 | 404 |
| GET | `/api/stalls/{id}/menu` | anyone | 200 list | 404 |
| GET | `/api/stalls/{id}/pickup-slots` | anyone | 200 list | 404 |
| GET | `/api/stalls/{id}/gcash-qr` | anyone | 200 image | 404 |
| GET | `/api/categories` | anyone | 200 list | |
| GET | `/api/cart` | customer | 200 | 401, 403 |
| POST | `/api/cart` | customer | 201 new line / 200 more added | 400, 404, 409 |
| PUT | `/api/cart/{itemId}` | customer | 200 | 400, 404, 409 |
| DELETE | `/api/cart/{itemId}` | customer | 204 | 404 |
| GET | `/api/orders` | customer | 200 list | |
| GET | `/api/orders/{id}` | customer | 200 | 404 |
| POST | `/api/orders` | customer | 201 + `Location` | 400, 409 |
| POST | `/api/orders/{id}/gcash` | customer | 200 | 400, 409 |
| POST | `/api/orders/{id}/cancel` | customer | 200 | 409 |
| GET | `/api/vendor/menu` | vendor | 200 list | 401, 403 |
| POST | `/api/vendor/menu` | vendor | 201 | 400, 409 |
| PUT | `/api/vendor/menu/{id}` | vendor | 200 | 400, 404, 409 |
| DELETE | `/api/vendor/menu/{id}` | vendor | 204 | 404 |
| GET | `/api/vendor/orders?view=active\|done` | vendor | 200 list | |
| PATCH | `/api/vendor/orders/{id}/status` | vendor | 200 | 400, 409 |
| POST | `/api/vendor/orders/{id}/confirm-gcash` | vendor | 200 | 409 |
| POST | `/api/vendor/orders/{id}/collect-cash` | vendor | 200 change | 400, 409 |
| POST | `/api/vendor/orders/{id}/cancel` | vendor | 200 | 409 |
| POST | `/api/staff/orders/{id}/action` | vendor, admin | 200 | 400, 404, 409 |
| GET | `/api/vendor/queue`, `history`, `sales`, `menu-page`, `settings` | vendor | 200 (CSV with `export=`) | 401, 403 |
| POST/PUT | `/api/vendor/stall/pause`, `open`, `limits`, `details`, `qr` | vendor | 200 | 400, 409 |
| PUT/DELETE | `/api/vendor/menu/{id}/stock`, `visibility`, `photo`, `picture` | vendor | 200 | 400, 404 |
| GET | `/api/admin/dashboard`, `orders`, `stalls`, `customers`, `audit` | admin | 200 (CSV with `export=csv`) | 401, 403 |
| POST | `/api/admin/stalls/{id}/open`, `/api/admin/customers/{id}/lift-penalty` | admin | 200 | 404, 409 |
| GET | `/api/session`, `/api/pages/home`, `/api/pages/stall/{id}` | anyone | 200 | 404 |
| GET | `/api/pages/checkout`, `orders`, `order/{id}`, `account` | logged in | 200 | 401, 404 |
| POST | `/api/account/password` | logged in | 200 | 400, 403 |
| GET | `/api/status?order=` or `?scope=` | logged in | 200 version (live refresh) | 401 |

How errors become status codes ([Infrastructure/ApiErrors.cs](CampusFood.Api/Infrastructure/ApiErrors.cs)):
- A failed `[Required]`, `[Range]` or `[RegularExpression]` check is **400**.
- Not logged in is **401**. The wrong kind of account is **403**.
- Something that does not exist, or belongs to another user or stall, is **404**.
- A business rule against the current state is **409**: sold out, stall closed, wrong order status, duplicate name.
- Too many login tries is **429**. Anything unexpected is **500**, logged on the server, with a plain message for the user.

## Project structure

```
CampusFood.Api/
  Program.cs                  services: EF Core, cookie auth, rate limit, errors, static files
  Controllers/                the REST endpoints (table above)
  Data/CampusFoodContext.cs   DbContext scaffolded from the database (do not edit, re-scaffold)
  Data/CampusFoodContext.Custom.cs   our additions to the model (partial class)
  Data/Db.cs                  transaction helper (audit user) and stored-procedure calls
  Data/Sql.cs, Stalls.cs      parameterized reads from the views, stall summaries and pickup times
  Models/Entities/            entity classes scaffolded from the tables
  Models/Requests.cs          request bodies with validation attributes
  Models/Dtos.cs              response shapes (LINQ projections)
  wwwroot/                    the frontend: index.html, css/style.css, js/ (core, ui, app, pages/), menu photos
database/
  campus_food.sql             tables, constraints, triggers, procedures, views, sample data
  app_api.sql                 the API's database account and its privileges
tests/api-test.mjs            end-to-end test of every endpoint (74 checks)
```

## Run it locally

You need the [.NET 10 SDK](https://dotnet.microsoft.com/download), PostgreSQL 15 or newer, and Node 18+ for the test.

1. Create the database, then the API account:
   ```powershell
   psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f database/campus_food.sql
   psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f database/app_api.sql
   psql -U postgres -d postgres -c "ALTER ROLE app_api PASSWORD 'choose-a-password'"
   ```
2. Store the connection string as a user secret. It never goes into Git:
   ```powershell
   cd CampusFood.Api
   dotnet user-secrets set "ConnectionStrings:CampusFood" "Host=localhost;Port=5432;Database=postgres;Username=app_api;Password=choose-a-password;Search Path=campus_food"
   ```
3. Run the API. It also serves the frontend:
   ```powershell
   dotnet run --launch-profile http
   ```
   Open http://localhost:5284. In Development the login page lists the sample accounts (password `Campus@2026`).
4. Test every endpoint, in a second terminal:
   ```powershell
   node tests/api-test.mjs
   ```

### Re-scaffold after a database change (Database-First)

```powershell
dotnet tool restore
cd CampusFood.Api
dotnet tool run dotnet-ef dbcontext scaffold "Name=ConnectionStrings:CampusFood" Npgsql.EntityFrameworkCore.PostgreSQL `
  -t campus_food.users -t campus_food.vendors -t campus_food.categories -t campus_food.menu_items `
  -t campus_food.menu_item_photos -t campus_food.vendor_gcash_qr -t campus_food.cart_items `
  -t campus_food.orders -t campus_food.order_items -t campus_food.payments `
  --output-dir Models/Entities --context-dir Data --context CampusFoodContext --no-onconfiguring --force
```

## Deploy (Render + Supabase)

1. **Supabase → SQL Editor:** run `database/campus_food.sql` (only for a new database), then `database/app_api.sql`, then give the account a password of your own:
   ```sql
   ALTER ROLE app_api PASSWORD 'a-long-random-password';
   ```
2. **Render → New → Blueprint:** pick this repository. Render reads `render.yaml` and asks for:
   - `DB_HOST`: Supabase → Connect → *Session pooler* host.
   - `DB_USER`: `app_api.<project ref>`.
   - `DB_PASSWORD`: the password from step 1.
3. Render builds the `Dockerfile` and starts the service. `/health` answers `ok` when it is up.

The free Render plan sleeps after 15 minutes without visits; the first visit after that takes about a minute.

## Team

| Member | Role | Built |
|---|---|---|
| Falame, Egian Ceazar | Project lead · Database & EF Core | Database-First scaffold, `CampusFoodContext`, LINQ queries, `app_api` privileges, deployment |
| Manzano, Joshua Kurt | Backend API developer | Controllers and endpoints, stored-procedure calls, validation, status codes and error handling |
| Abian, Ching San | Frontend developer | HTML structure, CSS layout and responsiveness, JavaScript views, fetch wrapper, client-side validation |
| Sajuela, Rayan | QA & documentation | End-to-end test script, README and API table, slides, demo script and video |

Group 6, Polytechnic University of the Philippines.

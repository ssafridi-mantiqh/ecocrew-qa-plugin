# The Ecocrew system in one page

For testers and coding agents. This explains how the parts connect, so a difference between two screens can be traced to the setting that causes it. `docs/FLOWS.md` lists the checks per flow. `data/flows.json` is the machine-readable version of both.

## Four surfaces

| Surface | Who uses it | What it does | Connected to |
| --- | --- | --- | --- |
| Web Admin | HQ super admin, franchise city admin, city ops, finance, customer support | Configures cities, warehouses, groups, slots, rate card, roles; watches orders, stock, settlements | Everything below reads what it sets |
| User App | Customers | Books a pickup | Serviceability, slots, payment modes and NGOs all come from the admin |
| Pickup App | Pickup executives | Collects, weighs, charges, pays out, closes | Prices from the rate card; orders assigned in the admin |
| Warehouse App | Warehouse managers, drivers | Inward, stock, dismantle, outward | Mirrors the admin warehouse pages |

## Access model

A role lists `accessibleModules`; the sidebar and routes follow it. Franchise roles are scoped to their city and warehouse; the dashboard is `dashboard_all` for HQ and `dashboard_franchise` for a franchise. Typical roles: Franchise City Admin, City Ops/Dispatcher, City Finance, Customer Support. Warehouse Manager, Pickup Executive and Driver are app users, not admin roles. Executives and managers cannot be deleted from the UI, only blocked.

## Flow A: how a city becomes bookable

```mermaid
flowchart TD
  HQ[HQ creates city] --> FA[Franchise admin] --> WH[Warehouse + manager]
  FA --> EX[Executives and drivers]
  FA --> G[Group + polygon, holes] --> SL[Slot limits] --> CAL[Calendar]
  CAL --> UA{User App serviceability}
  UA -->|open| OPEN[Customer can book]
  UA -->|closed| CLOSED[Not served]
```

Open means: slots active, warehouse active, group active with a polygon and slot limits above zero. Closed when the group is off, the address is in a hole, the limit is 0, or the slot is full.

## Flow B: an order from booking to profit

```mermaid
flowchart LR
  P[placed] --> A[assigned] --> R[onRoute] --> AR[arrived] --> IP[inProgress]
  IP -->|no pickup| C[comment / reschedule]
  IP --> W[weigh] --> CL[closed] --> PAY[payout, rating]
  PAY --> DA[driver_assigned] --> L[loaded] --> UL[un_loading] --> RW[reached_warehouse]
  RW --> UF[un_loaded, finalized] --> ST[stock, dismantle] --> OUT[outward sale] --> D[dashboard profit]
```

## Modules and what the plugin covers

| Module | Owner | Connects to | Flow in `data/flows.json` |
| --- | --- | --- | --- |
| Cities, Roles | HQ | scoping of everything | `city-setup` |
| Warehouses, Managers, Executives | Franchise admin | Pickup and Warehouse Apps | `city-setup`, `warehouse-stock` |
| Groups, Slots | Franchise admin, Ops | User App serviceability | `city-setup` |
| Rate card, Payment modes, NGOs | HQ, Finance | Pickup App, User App | `city-setup` |
| Orders (B2C) | Ops | all apps | `b2c-order` (`order b2c`) |
| B2B pickups | Ops | all apps | `b2b-order` (`order b2b`, plus list chains) |
| Eco store | Ops | admin only | `ecostore` |
| Stock, Inward, Outward, Fleet | Warehouse | Warehouse App | `warehouse-stock` |
| Settlements | Finance | orders, executives, NGOs | `settlements` |
| Users, Businesses, Slots, Feeds, Impacts, Drives, Festive offers, FAQs | Ops, Customer support | User App | `customers-content` |
| Every page | all | | `cross-cutting` |

Not covered yet: Warehouse App flows beyond stock (outward, dismantle, fleet, expenses, finance), the B2B warehouse unload and settlement legs.

## Rules a tester or agent must keep in mind

- An admin setting drives an app difference. Check Configuration, Slots and Groups before calling it a failure.
- Skip is not fail. A check that does not apply says why.
- A human decides anything outward-facing or irreversible.

# HosPOS feature backlog

Last research round: 2026-11-28. Round 2.

## How to read this

| Priority | Meaning |
| --- | --- |
| P0 | Blocks live trading, or leaves money records that staff cannot correct |
| P1 | Needed for normal daily service in a restaurant |
| P2 | Competitive feature, after P0 and P1 |
| P3 | Specific venue types or later growth |

Status: `Open`, `In progress`, `Done`.

"Offered by" comes from search-result summaries, mostly vendor pages. The pages
were not opened and the claims were not independently verified. Confirm a source
before copying a detailed behaviour from it.

"Today" describes the code as read on 2026-11-28, while another session was still
changing `apps/web`. Recheck it before starting an item.

## P0

| ID | Feature | Today | Offered by | Status |
| --- | --- | --- | --- | --- |
| P0-1 | Reverse a payment recorded in error, before the bill is settled, with a reason | Fixed by session `hospos-a0`: `reversePayment` command, Reverse buttons at settlement, reversed payments kept with a reason. The database has no reversal-reason column yet; add one with the server work (P0-5). `hospos-a0` reported `verify` passing (400 unit and database tests, 20 browser tests); this session did not run it | [Toast][toast-void] | Done (app only), 2026-11-28 |
| P0-2 | Refund a settled bill and issue a credit note | No refund command, table or credit-note number series. The database blocks payment changes on a `PAID` order | [Toast][toast-refund] | Open |
| P0-3 | Staff PIN sign-in, role permissions, manager approval for voids, discounts and refunds | Roles and `pos_pin_hash` exist in the schema. No sign-in or permission check in the app | [Toast][toast-void] | Open |
| P0-4 | Audit log of voids, discounts, reversals, refunds and bill reopens: who, when, why | Void and cancel reasons are kept; no single log and no verified identity | [Petpooja][petpooja-reports] | Open |
| P0-5 | Server API, authentication and sync (architecture Phase 2) | Not started. Data lives in one browser | Prerequisite for live trading; see [ARCHITECTURE.md](ARCHITECTURE.md) | Open |

## P1

| ID | Feature | Today | Offered by | Status |
| --- | --- | --- | --- | --- |
| P1-1 | Cash drawer session: opening float, paid in and paid out, expected cash, blind count, variance | Missing | [Square drawer][square-drawer], [Square sessions][square-session] | Open |
| P1-2 | Shift and day close report: gross and net sales, tax, payment methods, categories and items, voids, discounts, tips | Missing | [Square][square-close], [Petpooja][petpooja-reports] | Open |
| P1-3 | Kitchen display: station queues, ticket age colours, bump and recall, all-day counts, expediter view | Tickets are printed. Statuses and `bumpedReadyAt` exist but nothing advances them | [Toast KDS][toast-kds], [Toast fulfilment][toast-fulfil] | Open |
| P1-4 | Mark an item out of stock (86) from the terminal, and restore it | The app honours `isAvailable` and `outOfStockUntil` but has no command to change them | [Square][square-rest], [Restroworks reviews][restroworks] | Open |
| P1-5 | Menu management: items, prices, tax, modifiers, categories, kitchen station | Sample data only; no editor | [Restroworks reviews][restroworks] (multi-location menus) | Open |
| P1-6 | Stock receiving, adjustment and wastage with reasons | Sales deplete stock; nothing adds or corrects it | [Petpooja][petpooja-reports] (consumption reporting) | Done: wastage, corrections and counts with reasons, all kept in a stock ledger |
| P1-7 | Hold and fire, and coursing | Every unsent line is sent together | [Toast hold][toast-hold], [Toast courses][toast-course], [Square][square-log] | Open |
| P1-8 | Seat numbers: order by seat, shared items, split by seat | Lines have no seat. Split by item exists | [Toast][toast-seat], [Square][square-rest] | Open |
| P1-9 | Void part of a line's quantity | `voidLine` cancels the whole line | Gap found in code; no vendor source collected | Open |
| P1-10 | Customer data: notice and consent when saving a phone number, consent withdrawal, access and erasure | Names and phone numbers are saved with no consent record | Legal duty, not a vendor feature. Main duties reported to start 13 May 2027 ([summary][dpdp]); confirm with a legal adviser | Open |

## P2

| ID | Feature | Today | Offered by | Status |
| --- | --- | --- | --- | --- |
| P2-1 | Redeem loyalty points; points or punch-card rewards | Points accrue; nothing spends them | [Foodics][foodics] | Open |
| P2-2 | Gift cards: sell, track balance, accept as tender | No payment method for it | [Foodics][foodics] | Open |
| P2-3 | QR table ordering and pay at table, joining a server's open check | Missing | [Toast][toast-qr], [Foodics][foodics] | Open |
| P2-4 | Verified card and UPI payments through a terminal or gateway | Recorded by hand, unverified | [Foodics][foodics] (integrated checkout) | Open |
| P2-5 | Tip report and distribution | Tip stored per payment only | [Square][square-close] (card tip settlement) | Open |
| P2-6 | Allergen and dietary labels with guest filtering | Dietary type only | [Menu Tiger][menutiger] | Open |
| P2-7 | Aggregator and online ordering channels (Phase 3) | Schema only | [Restroworks reviews][restroworks] | Open |
| P2-8 | Analytics dashboards (Phase 3) | Missing | [Restroworks reviews][restroworks] | Open |
| P2-9 | Kitchen throttling: start queue and load balancing across stations | Missing | [Toast, July 2026][toast-jul] | Open |
| P2-10 | Staff-language choice on POS and kitchen display | No translation layer seen | [Toast, Fall 2026][toast-fall] | Open |
| P2-11 | Handheld waiter mode with upsell prompts | Phone layout and upsell logic exist; no dedicated waiter flow | [Toast Go 3][toast-go], [Foodics][foodics] | Open |
| P2-12 | Accounting export | Missing | [Lightspeed and Xero][lightspeed-xero] | Open |
| P2-13 | Suppliers, purchase orders and goods receiving (builds on P1-6) | Only a quick-commerce procurement table in the database | [MarketMan, xtraCHEF][inventory] | Done: suppliers, purchase orders, part and full receiving, purchases without an order, reorder suggestions |
| P2-14 | Stock counts and actual against theoretical food cost | Recipes and average costs exist; no counts or variance | [Restaurant365][r365] | Open |
| P2-15 | Product mix and menu engineering: popularity with margin per item (builds on P1-2) | Missing | [Toast reports][toast-reports] | Open |
| P2-16 | Compare outlets side by side | The schema supports many outlets; the app shows one | [Shift4][shift4] | Open |
| P2-17 | Text the guest when the table is ready; remote waitlist joining | Wait estimates and a waitlist exist; nothing sends messages | [SevenRooms][sevenrooms] | Open |
| P2-18 | Guest online booking, reminders, deposits or card holds against no-shows | Staff enter bookings; `whatsappReminderSent` is never set by a sender | [SevenRooms][sevenrooms] | Open |
| P2-19 | Online order limits per time slot and quoted preparation times (with P2-7) | Missing | [Toast quote times][toast-quote], [Deliverect][deliverect] | Open |

## P3

| ID | Feature | Offered by | Status |
| --- | --- | --- | --- |
| P3-1 | Hotel room charge and property-management integration | [Oracle Simphony][simphony] | Open |
| P3-2 | Self-service kiosk | [Oracle Simphony][simphony] | Open |
| P3-3 | Drive-thru mode | [Toast][toast-drive] | Open |
| P3-4 | Staff timekeeping and labour cost | [Toast, Fall 2026][toast-fall] | Open |
| P3-5 | Supplier invoice scanning | [xtraCHEF][inventory] | Open |
| P3-6 | Delivery zones, timings and driver handling | [Paytronix][paytronix] | Open |

## Rules for items above

- **Card payments (P2-4).** Use a payment terminal that keeps card data out of the
  POS, preferably a PCI-listed point-to-point encryption solution. An approved
  terminal alone does not remove PCI DSS duties ([PCI SSC FAQ][pci-faq]). Confirm
  scope with the acquiring bank.
- **Hotel room charge (P3-1).** A voided bill must post a reversal to the guest
  folio, and charges queued during an outage must not be lost
  ([article][folio], secondary source).
- **Kiosk (P3-2).** For sale in the EU, check the European Accessibility Act rules
  for self-service terminals, in force from 28 June 2025
  ([explainer][eaa], secondary source).

## To confirm before building

- **Credit notes (P0-2).** Indian GST amendments on post-sale discounts, credit
  notes and refunds were reported as effective 1 November 2026
  ([summary][gst-nov]). Secondary sources disagreed on invoice-linking rules.
  An accountant should confirm the credit-note content and numbering.

[toast-void]: https://support.toasttab.com/en/article/Voiding-Items-Payments-and-Checks?lang=en_US
[toast-refund]: https://support.toasttab.com/en/article/Understand-when-to-void-vs-refund
[toast-kds]: https://doc.toasttab.com/doc/platformguide/platformKDSOverview.html
[toast-fulfil]: https://support.toasttab.com/en/article/Item-and-Order-Fulfillment-on-KDS?lang=en_US
[toast-hold]: https://support.toasttab.com/en/article/Differences-Between-the-Send-Stay-and-Hold-Buttons
[toast-course]: https://support.toasttab.com/en/article/Course-Firing-Options?lang=en_US
[toast-seat]: https://support.toasttab.com/en/article/Order-by-Seat
[toast-qr]: https://support.toasttab.com/en/article/Mobile-Order-and-Pay-Overview?lang=en_US
[toast-jul]: https://community.toasttab.com/t5/product-updates/july-2026-product-updates-us/m-p/19045
[toast-fall]: https://pos.toasttab.com/news/toast-fall-release-2026
[toast-go]: https://pos.toasttab.com/news/toast-go-3-handheld-pos-global-launch
[toast-drive]: https://pos.toasttab.com/es-us/news/toast-drive-thru-launch-2026
[square-drawer]: https://square.com/help/us/en/article/5152
[square-session]: https://squareup.com/help/us/en/article/8344-start-and-end-a-cash-drawer-session
[square-close]: https://square.com/help/us/en/article/6594-end-of-day-reporting-with-square-for-restaurants
[square-rest]: https://squareup.com/us/en/point-of-sale/restaurants
[square-log]: https://squareup.com/gb/en/feature-log
[petpooja-reports]: https://petpooja.com/reports-and-analytics
[restroworks]: https://www.capterra.com/p/142877/Restroworks/reviews/
[foodics]: https://www.foodics.com/rms-features
[menutiger]: https://www.menutiger.com/blog/tableqr-alternative
[lightspeed-xero]: https://apps.xero.com/uk/app/lightspeed-restaurant-k-series
[simphony]: https://www.oracle.com/hospitality/products/hotel-point-of-sale-system/
[gst-nov]: https://regfollower.com/india-to-enforce-new-gst-rules-on-post-supply-discounts-from-1-november/
[dpdp]: https://www.legal500.com/firms/237811-saga-legal/c-india/news-and-developments/the-privacy-timer-starts-now-analysing-the-dpdp-rules-and-its-18-month-countdown
[inventory]: https://slashdot.org/software/comparison/MarketMan-vs-xtraCHEF/
[r365]: https://www.restaurant365.com/blog/6-key-restaurant-operational-reports-to-boost-your-menu-engineering/
[toast-reports]: https://pos.toasttab.com/blog/on-the-line/restaurant-pos-reports
[shift4]: https://dine.shift4.com/features/reporting-and-analytics
[sevenrooms]: https://sevenrooms.com/platform/reservations-waitlist/
[toast-quote]: https://support.toasttab.com/en/article/Managing-Your-Quote-Time-Strategy?lang=en_US
[deliverect]: https://www.deliverect.com/en/what-is
[paytronix]: https://manilatimes.net/2024/11/19/tmt-newswire/globenewswire/paytronix-upgrades-online-ordering-with-new-additive-lead-time-functionalities/2007487
[pci-faq]: https://www.pcisecuritystandards.org/faqs/1301/
[folio]: https://spacecoastdaily.com/2026/05/opera-pms-and-micros-pos-integration-better-payment-flow-for-hotels-and-restaurants/
[eaa]: https://accessible.org/eaa-self-service-terminals/

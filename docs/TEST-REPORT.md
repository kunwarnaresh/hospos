# HosPOS test report

Run date: 30 November 2026. Browser: Microsoft Edge on Windows. Data: the built-in sample restaurant.

## Summary

| Set | Result |
| --- | --- |
| Demo browser tests (101 numbered cases and 20 earlier journeys) | 121 of 121 pass |
| Business account browser tests (below) | 16 of 16 pass (1 December, see the note below the cases) |
| Shared rules, unit tests | 250 of 250 pass |
| Server tests: accounts, sign-in, email links, sync, isolation, misuse | 51 of 51 pass |
| Web store, unit and random-session tests | 115 of 115 pass |
| Database tests (includes TC-DB-01 to 04) | 87 of 87 pass |

## Server and business accounts round

Problems found while testing this build, all fixed:

| Found by | Problem | Fix |
| --- | --- | --- |
| Walk-through of the development site | Sign-up and login were refused: the web server's proxy changed the host name, so the cross-site check rejected the request | The proxy keeps the host name; TC-SAS-13 covers it |
| Production start-up check | A relative web folder setting stopped the server from starting | The path is resolved |
| Code review | PIN guessing was limited to a fixed 30-second pause | Each further lockout lasts twice as long, up to an hour |
| Code review | The account page showed the old name after renaming the restaurant | The current name is shown |
| Screen review | Low contrast on the Mark Clean button | Darker button background |
| Code review | Opening the account page in a second tab stopped the billing tab from saving: its next change was lost | The account page reads the saved data without taking it over; TC-SAS-14 covers it |
| Code review | A request with the header `Origin: null` (sent by sandboxed pages) caused a server error instead of a refusal | It is refused; the server tests cover it |

### Business account test cases

| ID | Case | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| TC-SAS-01 | The home page explains the product and leads to sign-up | Open the home page on a desktop and a phone. | Features, pricing, log in, create account and demo are offered; no sideways scrolling. | Pass |
| TC-SAS-02 | Signing up creates a restaurant ready for billing | Try a short password, then sign up properly and open billing. | The short password is refused; account page shows Business ID and 14-day trial; the floor is empty and saved. | Pass |
| TC-SAS-03 | An order appears on a second terminal | Take an order on one terminal; log in on another. | The second sees the table occupied with the item. | Pass |
| TC-SAS-04 | Billing continues offline and catches up | Disconnect, take an order, reconnect, check a second terminal. | Shows changes waiting; after reconnecting they are saved and visible elsewhere. | Pass |
| TC-SAS-05 | Work survives a reload and each terminal numbers its own bills | Print a bill on each of two terminals, then reload. | Invoice series T1 and T2; both bills remain. | Pass |
| TC-SAS-06 | A wrong password is refused | Log in with a wrong password. | One general message; nothing opens. | Pass |
| TC-SAS-07 | Signing out removes the restaurant from the browser | Take an order, sign out, then open the POS address. | The home page returns; the POS shows only the demo. | Pass |
| TC-SAS-08 | Staff switching and roles are checked by the server | Add a cashier in Admin; switch with a wrong then right PIN; try to open Admin. | Wrong PIN refused; the cashier has no admin screens; the owner can switch back. | Pass |
| TC-SAS-09 | A PIN-protected terminal starts locked | Require a PIN, reload, unlock. | Locked after reload; opens with the owner PIN and keeps working. | Pass |
| TC-SAS-10 | Menu changes reach other terminals | Mark a dish sold out on one terminal. | It is disabled on the other. | Pass |
| TC-SAS-11 | A signed-out terminal keeps its unsent work until you log in again | Change the password on another terminal, take an order on the first, log in again. | The first says it is signed out and keeps the change; after login it is saved. | Pass |
| TC-SAS-12 | The demo and the account never share data | Take a demo order, then sign up. | The new account has no orders; the demo is unchanged afterwards. | Pass |
| TC-SAS-13 | Sign-up and login work through the web server's API proxy | Use the address of the web server (as in development) to sign up, take an order and log in again. | The server accepts the requests and saves the order. | Pass |
| TC-SAS-14 | The account page in another tab leaves the POS saving | With billing open, open the account page in a second tab of the same browser, then take an order in the first. | The order is saved; the billing tab is not told that its data was opened elsewhere. | Pass |

| TC-SAS-15 | The email address is confirmed from the emailed link | Sign up, open the emailed link, confirm, then open the same link again. | The account page asks for confirmation until it is done; the link works only once. | Pass |
| TC-SAS-16 | A forgotten password is replaced by an emailed link | With billing open on one terminal, ask for a reset on a phone, choose a new password and log in. | The old password stops working, the new one works, and the first terminal is signed out. | Pass |

TC-SAS-15 and 16 were added with email verification and password reset on
1 December. In that run 14 cases passed together; these two failed because
another test run rebuilt the web app underneath them, and passed when run again.
The browser tests read emails from a file. No real mail provider has been tried;
`apps/api/test/mailer.test.ts` checks sending against a local stand-in.

The server tests are in `apps/api/test/`.

## Admin panel round

The admin screens, staff sign-in and roles were added after the first round below. New cases: TC-ADM-01 to 17, TC-ROL-01 to 06 and TC-UPG-01. Problems found while testing the new build, all fixed:

| Found by | Problem | Fix |
| --- | --- | --- |
| TC-RSP-04 | The longer top bar pushed payment buttons off a landscape phone | The top bar stays on one row from tablet width up |
| Screen review | Admin tables squeezed words letter by letter on phones | Each record is shown as a card on phones |
| Screen review | The top bar wrapped on small phones | Shorter labels on phones |
| Code review | Moving a counter order to a table took the current menu price, not the agreed one | The agreed price is kept and the zone surcharge added |

## First round: defects found and fixed

| Severity | Case | Problem | Fix |
| --- | --- | --- | --- |
| Critical | TC-SYS-06 | Over a plain HTTP network address no order could be taken | IDs are now made with a method that works there |
| High | TC-DSC-02 | Lowering the quantity of a flat-discounted item closed the bill at 0 and released the table | Bill is refused until the discount fits |
| High | TC-SYS-03 | Without browser tab locks, an old tab could overwrite newer orders | The old tab stops saving and asks for a reload |
| Medium | TC-CTR-01, 02, 03 | A counter order did not follow the guest to a table | The order moves to the chosen table at that zone's prices |
| Medium | TC-RES-05 | A booking days away could be seated or marked no-show | Offered only within 12 hours of the booking time |
| Low | TC-DSC-03 | Editing a bill discount lost its reason | Reason is filled in (coupon names are not) |
| Low | TC-DB-03 | `npm run db:migrate` ignored the `.env` file | The file is read; shell variables take priority |

Also changed: if the temporary test database cannot be created, the test run now shows the reason.

TC-FLR-06 and TC-BIL-02 failed on the first run because of mistakes in the tests.

## Run stability

Some earlier full runs on 30 November had tests exceed the 30-second limit while the test PC's processor was at 100%. No expected value was wrong. After the animated background was made still, the last full runs completed without timeouts.

## How to run

```sh
npm run verify              # everything
npm run test:e2e -- -g TC-PAY   # one area of browser cases
```

Browser cases are in `apps/web/e2e/cases-*.spec.ts`; database cases are in `db/test/cli.test.mjs`.

## Not covered

- Real printers, card machines, UPI payment confirmation, phones and tablets (screen sizes were simulated).
- Firefox and Safari.
- A deployed server: tested on this PC only. No load test, email service or payment gateway.
- Long-term speed: the app slows as sales build up on one device.

## Test cases

### Admin screens

| ID | Case | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| TC-ADM-01 | The owner can open every admin section | Open Admin and visit each section. | Eleven sections (including Dashboard and Reports), each showing its screen. | Pass |
| TC-ADM-02 | Restaurant details appear on new bills | Try a wrong GSTIN, then save a new name. Print a bill. | The wrong GSTIN is refused; the bill shows the new name. | Pass |
| TC-ADM-03 | A new dish can be sold and survives a reload | Add Masala Dosa at ₹150, reload, order it. | It is on the menu and bills ₹158 with 5% GST. | Pass |
| TC-ADM-04 | A price change applies to new orders only | Order Paneer Tikka on T1, raise its price to ₹300, order on T4. | T1 keeps ₹280; T4 shows ₹300. | Pass |
| TC-ADM-05 | Options added to a dish are offered when ordering | Give Paneer Tikka an optional "Extra Paneer" for ₹60, then order it. | The option is offered and priced. | Pass |
| TC-ADM-06 | A dish marked sold out cannot be ordered | Mark Paneer Tikka sold out, then available again. | Its tile is disabled, then enabled. | Pass |
| TC-ADM-07 | A removed dish leaves the menu but stays on open orders | Remove Butter Chicken while T2 has it. | Not on the menu; T2 still lists it. | Pass |
| TC-ADM-08 | A new category appears on the order screen | Add the category "Soups". | It is in the category list when ordering. | Pass |
| TC-ADM-09 | A new table appears on the floor and takes orders | Add table T9 with 6 seats in Main Dining. | T9 is on the floor, available; an order can be taken. | Pass |
| TC-ADM-10 | A busy table cannot be removed; a free one can | Try to remove T2, then remove T4. | T2 is refused with a reason; T4 leaves the floor. | Pass |
| TC-ADM-11 | A new zone applies its price multiplier | Add zone "Garden" at 1.2 and table G1 in it. Order Paneer Tikka there. | It costs ₹336. | Pass |
| TC-ADM-12 | A recipe limits sales to the stock held | Add Rice (1 kg) and give Jeera Rice a recipe of 0.4 kg. | The order screen shows only 2 left. | Pass |
| TC-ADM-13 | A new coupon can be applied to a bill | Create SAVE50 (₹50 off, minimum ₹200). Apply it to ₹280. | Total ₹242. | Pass |
| TC-ADM-14 | A customer added in admin is found at the till | Add customer "Leela", then type the number on an order. | Leela is offered. | Pass |
| TC-ADM-15 | A backup restores earlier data | Download a backup, rename the restaurant, restore the file. | The earlier name returns. | Pass |
| TC-ADM-16 | A file that is not a backup is refused | Restore a text file. | A message; nothing changes. | Pass |
| TC-ADM-17 | The admin screens work on a phone | At 360×640 add a menu item. | No sideways page scrolling; the item is saved. | Pass |

### Roles and sign-in

| ID | Case | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| TC-ROL-01 | Switching user needs the right PIN and removes admin access | Switch to the cashier with a wrong PIN, then the right one. Visit /admin. | Wrong PIN refused; no Admin link; the admin address is refused. | Pass |
| TC-ROL-02 | The owner can give a role a new permission | As cashier try to void a sent item. As owner allow it, then void as cashier. | Refused first, allowed after the change. | Pass |
| TC-ROL-03 | A new staff member can sign in | Add "Divya" as outlet manager with PIN 5678 and switch to her. | She sees admin without Restaurant, Roles or Backup. | Pass |
| TC-ROL-04 | A deactivated person cannot sign in | Deactivate Vikram, open Switch user. | Vikram is not listed. | Pass |
| TC-ROL-05 | With sign-in required the app starts locked | Turn on the PIN setting, reload, sign in, press Lock. | Nothing is shown until a correct PIN. | Pass |
| TC-ROL-06 | A waiter is offered only waiter work | Switch to the waiter; try to take payment on T5. | No layout editing; payment is refused. | Pass |

### Upgrade of saved data

| ID | Case | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| TC-UPG-01 | Data saved by the earlier version opens with its orders | Save data in the old format (no roles, cashier signed in) and reload. | The order is kept, the sample owner is signed in and admin opens. | Pass |

### Ordering

| ID | Case | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| TC-ORD-01 | Adding the same item twice stacks it | Open T1. Tap Paneer Tikka twice. | One line, quantity 2, line total ₹560. | Pass |
| TC-ORD-02 | Portion and add-on choices change the price | Open T1. Tap Butter Chicken, choose Half and Extra Gravy, add. | Button and cart show ₹300 (380 − 140 + 60). | Pass |
| TC-ORD-03 | Quantity can be chosen with the options | Tap Chicken Biryani, choose Family and Boiled Egg, quantity 2. | Adds 2 at ₹685 = ₹1,370. | Pass |
| TC-ORD-04 | Stock cannot be oversold | Prawns have stock for 3. Add 3, then try a fourth from the cart. | The fourth is refused with a message. | Pass |
| TC-ORD-05 | A sold-out item cannot be tapped or scanned | Open T1. Check Kulfi, then type its code 502 and press Enter. | Tile is disabled and labelled Out of stock; scanning shows a message and adds nothing. | Pass |
| TC-ORD-06 | Search finds by name or code and explains misses | Search "paneer" + Enter; "zzz" + Enter; "301" + Enter; press Escape. | Several-match and no-match messages; exact code adds Garlic Naan; Escape clears. | Pass |
| TC-ORD-07 | Diet filters and categories narrow the menu | Tap Veg Only, then Non-Veg, then the Beverages category. | Only matching items show; the two diet filters replace each other. | Pass |
| TC-ORD-08 | Guest count stays within limits | Open T1, add two guests, remove them. | Shows 3 pax then 1 pax; cannot go below 1. | Pass |

### Kitchen tickets

| ID | Case | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| TC-KOT-01 | One ticket per kitchen station, then an add-on ticket | Add Paneer Tikka and Sweet Lassi, send. Add Garlic Naan, send. | Two NEW tickets (tandoor, bar), then one ADDON ticket. | Pass |
| TC-KOT-02 | Cooking notes reach the kitchen | Add Paneer Tikka, pick "Jain" and type "No garlic", send. | Ticket shows both notes. | Pass |
| TC-KOT-03 | A sent item can only be voided, with a cancel ticket | Send Paneer Tikka, open the line, void it with a reason. | No quantity buttons after sending; a CANCEL ticket prints; the total returns to ₹0. | Pass |
| TC-KOT-04 | Turning auto-print off stops kitchen printing | Turn auto-print off, add an item, send. | Ticket is sent but nothing prints. | Pass |
| TC-KOT-05 | Shortcuts are harmless on an empty order | Open T1 and press F2, F4, F8 without adding anything. | Nothing happens; T1 stays free. | Pass |

### Discounts and coupons

| ID | Case | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| TC-DSC-01 | Impossible discounts are refused | Try an item discount of 101% and a flat ₹999 on a ₹280 line. | Both are refused with a message. | Pass |
| TC-DSC-02 | A flat item discount cannot make the item free after the quantity drops | Add 2 Paneer Tikka (₹560). Give ₹500 off the line. Reduce to 1. Print the bill. | The bill is refused until the discount fits the line; it is never billed at ₹0. | Pass (**app fixed**) |
| TC-DSC-03 | Editing a bill discount keeps its reason | Apply 10% with reason "Regular guest". Open the discount again. | Value and reason are both filled in, ready to change. | Pass (**app fixed**) |
| TC-DSC-04 | Coupons check the code and the minimum bill | On a ₹280 order try "nope", then FLAT100, then welcome10. | Invalid and below-minimum refused; WELCOME10 gives 10% (total ₹265). | Pass |
| TC-DSC-05 | A discount can be removed | Apply 20% bill discount, then Remove. | Total goes back from ₹235 to ₹294. | Pass |

### Counter orders

| ID | Case | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| TC-CTR-01 | A counter order moves to a table when the guest decides to eat in | At the counter add Paneer Tikka, tap Dine-In, then tap table T4. | The same order opens on T4 with the item; no packaging charge; total ₹294; counter is empty. | Pass (**app fixed**) |
| TC-CTR-02 | Moving a counter order to the rooftop applies the rooftop price | Add Paneer Tikka at the counter, tap Dine-In, tap table R4. | Item costs ₹308; total ₹323. | Pass (**app fixed**) |
| TC-CTR-03 | Choosing a busy table keeps the counter order waiting | Add an item at the counter, tap Dine-In, tap busy table T2, then Cancel. | A message explains T2 is not free; the counter order is still there. | Pass (**app fixed**) |
| TC-CTR-04 | Packaging is charged on takeaway only | Add Paneer Tikka at the counter. | Packaging ₹10; total ₹305 (rounded up from ₹304.50). | Pass |

### Customers

| ID | Case | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| TC-CUS-01 | A new customer is saved, removed and found again | Type a new number, save "Ravi", remove, type the number again. | Ravi is offered for the order. | Pass |
| TC-CUS-02 | A paid bill adds a visit and loyalty points | Attach Meera (142 pts, 11 visits) to a ₹294 order and pay. Look her up again. | 144 points and 12 visits. | Pass |

### Tax and totals

| ID | Case | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| TC-TAX-01 | 5% GST is split equally into CGST and SGST | Dine-in: one Paneer Tikka. | Subtotal ₹280, CGST ₹7, SGST ₹7, total ₹294. | Pass |
| TC-TAX-02 | Tax is taken out of a tax-inclusive price | Dine-in: one Packaged Water (₹40 including 18% GST). | Subtotal ₹33.90, CGST ₹3.05, SGST ₹3.05, total ₹40. | Pass |
| TC-TAX-03 | Two tax rates on one bill | Paneer Tikka (5%) and Water (18% inclusive). Print the bill. | CGST ₹10.05, total ₹334; the bill lists both rates. | Pass |
| TC-TAX-04 | Item discount lowers the taxable value and the total rounds | 20% off one Paneer Tikka, plus 2 Garlic Naan. | CGST ₹8.85; total ₹372 with ₹0.30 round off. | Pass |
| TC-TAX-05 | Flat bill discount is taken before tax | 2 Paneer Tikka with ₹100 off the bill. | CGST ₹11.50, total ₹483. | Pass |
| TC-TAX-06 | Rooftop prices carry the 10% zone surcharge | On R4 add Paneer Tikka. | Price ₹308, total ₹323. | Pass |

### GST: B2B invoices, rates and returns

| ID | Case | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| TC-GST-01 | A business customer gets a B2B tax invoice | Add a customer with a GSTIN but no address, then with one. Bill them at the counter. | The GSTIN alone is refused; the bill names the buyer, their address and GSTIN, and the place of supply. | Pass |
| TC-GST-02 | GST rates are checked and alcohol is billed with state VAT | Save a dish at 12%, then a drink marked state VAT at 20%. Bill it with a Paneer Tikka. | The 12% GST rate is refused; the bill shows CGST and SGST on the food and VAT on the drink. | Pass |
| TC-GST-03 | The GST returns reports cover bills printed today | Print a bill, open Reports and look at each GST return report; download one. | Rate, HSN and invoice series reports show today's bill; the download is a CSV file. | Pass |

### Bills

| ID | Case | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| TC-BIL-01 | The printed bill carries the legal details | Print a bill for one Paneer Tikka. | Tax invoice with GSTIN, FSSAI, invoice number, HSN, tax lines, total and demo warning. | Pass |
| TC-BIL-02 | A printed bill is locked until reopened, and keeps its number | Print, check editing, reopen, add an item, print again. | Locked while printed; same invoice number after reprint. | Pass (test corrected) |
| TC-BIL-03 | Invoice numbers run in sequence | Print bills on T1 then T4. | The second number is one higher. | Pass |
| TC-BIL-04 | A fully discounted bill closes without payment | 100% bill discount, then print. | Message that nothing is due; the table needs cleaning. | Pass |

### Payments

| ID | Case | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| TC-PAY-01 | Cash shows the change and blocks a short amount | Bill ₹294. Enter ₹200 received, then ₹500. | Short ₹94 and disabled; then change ₹206 and enabled. | Pass |
| TC-PAY-02 | A cash tip counts against the money received | Tip ₹20 with ₹300, then ₹400 received. | Short ₹14, then change ₹86. | Pass |
| TC-PAY-03 | The UPI QR asks for the bill plus tip | Choose UPI QR and add a ₹20 tip. | QR requests ₹314.00 and follows the amount. | Pass |
| TC-PAY-04 | Part payments by different methods settle the bill | Pay ₹100 by debit card, ₹100 by wallet, rest by credit card. Print receipt. | Due falls each time; paid in full; receipt lists all three. | Pass |
| TC-PAY-05 | More than the amount due is refused | Enter ₹295, 0 and text as the amount. | The pay button stays disabled. | Pass |
| TC-PAY-06 | Closing the payment window keeps part payments | Pay ₹100, close, reopen settlement. | Paid ₹100, due ₹194; bill cannot be reopened. | Pass |
| TC-PAY-07 | A reversed payment is left off the receipt | Pay ₹100 cash, reverse it, pay the full bill by UPI, print the receipt. | Receipt shows only the UPI payment. | Pass |

### Split bills

| ID | Case | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| TC-SPL-01 | Equal split adds up exactly | Split the ₹756 bill 5 ways. | The five shares total ₹756.00. | Pass |
| TC-SPL-02 | Custom split must cover the bill exactly, then each part is paid | Try ₹500 + ₹200, then ₹500 + ₹256; pay both. | The first is refused as unassigned; the second settles in two payments. | Pass |
| TC-SPL-03 | The split cannot change after money is taken | Split equally, pay one share. | Split type buttons disappear; the paid share is marked paid. | Pass |
| TC-SPL-04 | A split can be abandoned before any payment | Confirm an equal split, then choose No split. | The full ₹756 is due as one payment. | Pass |

### Floor plan

| ID | Case | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| TC-FLR-01 | Table counts match the floor | Load the floor plan. | 9 available, 1 occupied, 2 KOT running, 1 bill printed, 1 reserved, 1 cleaning. | Pass |
| TC-FLR-02 | The table panel summarises the running order | Tap T2. | Shows items with sent state, guests, total and actions. | Pass |
| TC-FLR-03 | A dirty table cannot take an order until cleaned | Tap dirty table R1, check the actions offered, then Mark Clean. | No New order button while dirty; available after Mark Clean. | Pass |
| TC-FLR-04 | Merged tables share one bill and are released together | Order on T4 and T1, merge T4 into T1, pay. | Label T1+T4, both items on one bill, both tables need cleaning after payment. | Pass |
| TC-FLR-05 | Billed and dirty tables cannot be merged | Start a merge from T1 and choose billed T5. | A message explains why; nothing merges. | Pass |
| TC-FLR-06 | Transfer refuses a busy table and can be cancelled | Transfer T2 to busy T7, then Cancel. | Message shown; T2 keeps its order. | Pass (test corrected) |
| TC-FLR-07 | An order opened by mistake can be cancelled from the floor | Add an item on T1, return, cancel the order with a reason. | T1 is available again. | Pass |
| TC-FLR-08 | Rotating and resizing a table is saved | Edit layout, select T8, rotate twice and widen, reload. | Rotation 30° and new width remain. | Pass |
| TC-FLR-09 | A table cannot be dragged off the floor plan | Edit layout and drag T8 far past the bottom right. | Stored position keeps the table inside 1000 × 460. | Pass |
| TC-FLR-10 | Tables can be opened with the keyboard | Focus T1, press Enter, press Escape. | The panel opens and focus returns to T1. | Pass |

### Bookings and waitlist

| ID | Case | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| TC-RES-01 | A walk-in joins the queue and is seated | Add walk-in "Neha", party of 2, then Seat at Best-Fit Table. | Neha appears with a wait, is seated at a named table and leaves the queue. | Pass |
| TC-RES-02 | A party too big for any table is told to merge | Add a walk-in of 12 and try to seat them. | "Merge needed" and a clear refusal. | Pass |
| TC-RES-03 | Bad bookings are refused | Book in the past; book 6 people on a 4-seat table; book over an existing booking. | Each shows its own message and nothing is saved. | Pass |
| TC-RES-04 | A booking holds its table shortly before it is due | Book T4 for 13:30 (30 minutes from now). | T4 shows Reserved with the guest name. | Pass |
| TC-RES-05 | A booking for another day cannot be seated or marked no-show today | Book a table for 3 December. | It is listed with its date and offers only Confirm or Cancel. | Pass (**app fixed**) |
| TC-RES-06 | A booking later today can still be seated early | Look at the 15:30 booking. | Seat and No-show are offered. | Pass |
| TC-RES-07 | Confirm, no-show and cancel update the list and the floor | Confirm Joseph; mark Rahul no-show; cancel Fatima. | Joseph is confirmed; T3 is released; entries no longer offer actions. | Pass |
| TC-RES-08 | A walk-in who leaves can be removed | Remove Priya from the queue. | The queue drops to one. | Pass |

### Saved data, tabs and network

| ID | Case | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| TC-SYS-01 | Orders and settings survive a reload | Switch to light mode, add an item on T1, reload. | Light mode and the order are still there. | Pass |
| TC-SYS-02 | Reset asks first | Add an item, press Reset demo and refuse; press again and accept. | Refusing keeps the order; accepting restores the sample floor. | Pass |
| TC-SYS-03 | Without browser tab locks, an out-of-date tab cannot overwrite newer data | In a browser without Web Locks (plain HTTP): open two tabs. Take an order in the second, then in the first. | The first tab stops and asks for a reload; the second tab's order is kept. | Pass (**app fixed**) |
| TC-SYS-04 | Unknown addresses return to the floor plan | Visit /nowhere and /pos/terminal/unknown. | Both show the floor plan. | Pass |
| TC-SYS-05 | Billing works without a network and says so | Go offline, take an order, go back online. | Offline badge while disconnected; the order remains. | Pass |
| TC-SYS-06 | A terminal on a plain HTTP network address can take orders | In a browser as served over plain HTTP (no secure-only features): add an item and print the bill. | The order is taken and billed with no error. | Pass (**app fixed**) |

### Screen sizes

| ID | Case | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| TC-RSP-01 | A sale can be completed on a small phone | At 360×640: open the counter, add an item, take cash. | No sideways scrolling; payment completes. | Pass |
| TC-RSP-02 | A sale can be completed on a large phone | At 430×932: open the counter, add an item, take cash. | No sideways scrolling; payment completes. | Pass |
| TC-RSP-03 | A sale can be completed on a tablet upright | At 768×1024: open the counter, add an item, take cash. | No sideways scrolling; payment completes. | Pass |
| TC-RSP-04 | A sale can be completed on a phone sideways | At 844×390: open the counter, add an item, take cash. | No sideways scrolling; payment completes. | Pass |
| TC-RSP-05 | A sale can be completed on a full HD desktop | At 1920×1080: open the counter, add an item, take cash. | No sideways scrolling; payment completes. | Pass |

### Database setup command

| ID | Case | Steps | Expected result | Result |
| --- | --- | --- | --- | --- |
| TC-DB-01 | Missing DATABASE_URL is explained | Run the command with no setting. | Message and failure exit. | Pass |
| TC-DB-02 | Sets up an empty database once | Run twice on a new database. | 7 migrations, then "Already up to date". | Pass |
| TC-DB-03 | Reads the .env file | Put DATABASE_URL in .env and run. | Migrations are applied. | Pass (**app fixed**) |
| TC-DB-04 | Unreachable server | Point at a closed port. | Clear error and failure exit. | Pass |

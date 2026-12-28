import type { Card } from "./game.ts";
// A variant may revisit a rule. Never advertise an old prompt as a new test.
// One-based days. Day one and selected review days are generated in game.ts.
const openers: Record<
  number,
  [string, string[], number, number, string, string]
> = {
  2: [
    "A bag costs ₹800 after a 20% discount. What was the original price?",
    ["₹960", "₹1,200", "₹1,000", "₹900"],
    2,
    2,
    "₹800 is 80% of the original, so divide it by 0.8.",
    "80% is four fifths. One fifth is ₹200, so five fifths cost ₹1,000.",
  ],
  3: [
    "A bag and its tag cost ₹110 together. The bag costs ₹100 more than the tag. What does the tag cost?",
    ["₹5", "₹10", "₹15", "₹20"],
    0,
    1,
    "Take ₹100 from the ₹110 total. That leaves ₹10 for the tag.",
    "Remove the ₹100 difference. The remaining ₹10 is split equally. ₹105 + ₹5 = ₹110.",
  ],
  4: [
    "Three identical bags cost ₹1,800. You buy two at the same unit price and use one ₹150 voucher. What do you pay?",
    ["₹900", "₹1,200", "₹1,350", "₹1,050"],
    3,
    3,
    "Each bag costs ₹600. Take the voucher off the two-bag total once.",
    "₹1,800 ÷ 3 = ₹600. Two bags cost ₹1,200. One voucher brings that down to ₹1,050.",
  ],
  5: [
    "A bag sells for ₹750 before tax. Tax adds 12% of that price. What is the total?",
    ["₹840", "₹822", "₹850", "₹762"],
    0,
    3,
    "The price includes a 12 rupee tax, so add 12.",
    "10% is ₹75 and 2% is ₹15. Add ₹90 to ₹750 to get ₹840.",
  ],
  6: [
    "A pack holds 24 litres. It is three quarters full. How many more litres fit?",
    ["4 L", "6 L", "8 L", "18 L"],
    1,
    3,
    "Three quarters of 24 is 18. That’s how much space is available.",
    "18 litres are already used. The remaining quarter is 24 ÷ 4 = 6 litres.",
  ],
  8: [
    "A backpack costs ₹900. One store offers 15% off and another takes ₹150 off. How much cheaper is the better deal?",
    ["₹10", "₹25", "₹15", "₹30"],
    2,
    2,
    "15% of ₹900 is ₹135. The flat discount saves another ₹15.",
    "The two prices are ₹765 and ₹750. The ₹150 discount wins by ₹15.",
  ],
  9: [
    "A shop buys a bag for ₹800 and sells it for ₹1,000. What is the profit as a percentage of cost?",
    ["10%", "20%", "25%", "30%"],
    2,
    1,
    "The profit is ₹200 out of the ₹1,000 selling price, or 20%.",
    "The question specifies cost. ₹200 ÷ ₹800 = 25%.",
  ],
  10: [
    "You have ₹2,000. Each bag costs ₹475 and delivery is ₹150 once per order. How many bags can you buy in one order?",
    ["2", "3", "4", "5"],
    1,
    1,
    "After delivery, you have ₹1,850 for bags. Four cost ₹1,900.",
    "Three bags and delivery cost ₹1,575. Four and delivery would cost ₹2,050.",
  ],
  11: [
    "Four bags weigh 2 kg each. A fifth weighs 7 kg. What is the average weight of the five?",
    ["2 kg", "4.5 kg", "5 kg", "3 kg"],
    3,
    1,
    "The two weights are 2 and 7. Their midpoint is 4.5.",
    "Four bags share the lighter weight. The total is 15 kg, divided by five bags.",
  ],
  12: [
    "Two bags cost ₹720. The larger costs twice as much as the smaller. How much is the smaller one?",
    ["₹240", "₹360", "₹180", "₹480"],
    0,
    0,
    "One small plus two small makes three equal shares.",
    "₹720 ÷ 3 = ₹240. The larger costs ₹480. Together they cost ₹720.",
  ],
  13: [
    "A backpack is marked up from ₹600 to ₹750. What percentage discount on ₹750 would undo the increase?",
    ["25%", "15%", "20%", "30%"],
    2,
    0,
    "It rose by 25%, so a 25% cut reverses the change.",
    "The required cut is ₹150 out of ₹750. The new base makes that 20%.",
  ],
};
const ticket: Record<number, [string, number, string, string]> = {
  2: [
    "Three adult tickets cost ₹450 in total. A child ticket costs half as much as one adult ticket. What do two child tickets cost?",
    150,
    "Rupees",
    "One adult pays ₹150. Two half-price tickets together cost the same.",
  ],
  3: [
    "Tickets numbered 18 through 42 are sold, including both ends. How many tickets were sold?",
    25,
    "Tickets",
    "42 − 18 counts the gaps. Add one to count both ends.",
  ],
  4: [
    "A hall has 12 rows with 15 seats each. Every third row is closed. How many seats are open?",
    120,
    "Seats",
    "Rows 3, 6, 9 and 12 are closed. Eight open rows hold 8 × 15 = 120 people.",
  ],
  5: [
    "A show needs 50 paid bookings. It has 54 reservations. Six never paid and three others got refunds. How many more paid bookings are needed?",
    5,
    "Bookings",
    "54 − 6 − 3 = 45 current paid bookings. The gap is five.",
  ],
  6: [
    "A group splits ₹840 equally for tickets. Two more friends join and the same total is split equally among six people. How much less does each original person pay?",
    70,
    "Rupees",
    "Four people paid ₹210 each. Six pay ₹140 each. The difference is ₹70.",
  ],
  7: [
    "Thirty of 40 seats in one room and ten of 60 in another are occupied. What percentage of all seats is occupied?",
    40,
    "Percent",
    "40 occupied seats out of 100 gives 40%.",
  ],
  9: [
    "A cinema sold 60% of its seats. It has 48 unsold seats. How many seats are there altogether?",
    120,
    "Seats",
    "The 48 empty seats are 40% of the total. Divide 48 by 0.4.",
  ],
  10: [
    "You sold 80 tickets at ₹50 and refunded 5 tickets in full. How many rupees did you keep?",
    3750,
    "Rupees",
    "75 tickets remain paid. Multiply 75 by ₹50.",
  ],
  11: [
    "A team buys tickets numbered 97 through 105. Both ends count. How many tickets is that?",
    9,
    "Tickets",
    "105 − 97 + 1 = 9. Include the first ticket.",
  ],
  12: [
    "Each row seats eight. What is the minimum number of rows needed to seat 65 people?",
    9,
    "Rows",
    "Eight rows hold 64. The last person needs a ninth row.",
  ],
  13: [
    "A venue has 24 VIP seats, one fifth of all seats. How many seats are not VIP?",
    96,
    "Seats",
    "The remaining four fifths contain 4 × 24 seats.",
  ],
  14: [
    "120 tickets were issued. A quarter were free. Ten paid tickets were later refunded. How many tickets remain paid?",
    80,
    "Tickets",
    "30 were free. Of the 90 paid tickets, ten were refunded.",
  ],
};
const clock: Record<number, [string, number, string, string]> = {
  2: [
    "The first bus leaves at 8 am. A bus leaves every 12 minutes. How many departures are there by 9 am, including both ends?",
    6,
    "Buses",
    "Count 8:00, 8:12, 8:24, 8:36, 8:48 and 9:00.",
  ],
  3: [
    "Two taps each fill a tank alone in 24 minutes. At the same steady rates, how many minutes do they take together?",
    12,
    "Minutes",
    "The two taps double the rate, halving the time.",
  ],
  4: [
    "A video lasts 45 minutes. You play it at 1.5× speed with no pauses. How many minutes do you spend watching?",
    30,
    "Minutes",
    "Every real minute covers 1.5 recorded minutes. 45 ÷ 1.5 = 30.",
  ],
  5: [
    "A timer gains 3 seconds every 2 minutes of real time. After 20 real minutes, by how many seconds is it ahead?",
    30,
    "Seconds",
    "Ten intervals of two minutes each add 3 seconds.",
  ],
  6: [
    "A rider travels for an hour at 20 km/h and an hour at 40 km/h. What is the overall speed in km/h?",
    30,
    "km/h",
    "60 km in two hours is 30 km/h. Here the times are equal.",
  ],
  7: [
    "A workshop starts at 10:45 am and ends at 12:20 pm. There is a 15-minute break. How many minutes of work are there?",
    80,
    "Minutes",
    "95 minutes pass. Subtract the 15-minute break.",
  ],
  8: [
    "A program processes 120 rows at 40 per minute, then 120 at 60 per minute. What is the average in rows per minute?",
    48,
    "Rows/min",
    "The batches take 3 and 2 minutes. Divide 240 rows by five minutes.",
  ],
  9: [
    "A printer takes six minutes for 90 pages. How many pages can three identical printers print together in four minutes?",
    180,
    "Pages",
    "Each prints 15 pages per minute. Three print 45 per minute, or 180 in four minutes.",
  ],
  10: [
    "A 72-minute lecture is played at 1.5× speed. You also take a 7-minute break. How long until you finish?",
    55,
    "Minutes",
    "72 ÷ 1.5 = 48 minutes of viewing. Add seven minutes.",
  ],
  11: [
    "A runner covers 3 km in 15 minutes and 2 km in 10 minutes. How many minutes per kilometre is that overall?",
    5,
    "Min/km",
    "The runner takes 25 minutes for 5 km. Divide time by distance.",
  ],
  12: [
    "One reminder rings every 6 minutes and a second every 8. Both ring now. In how many minutes will they next ring together?",
    24,
    "Minutes",
    "24 is the smallest positive multiple of both 6 and 8.",
  ],
  13: [
    "Two jobs run at the same time. One takes 12 minutes and one takes 17. A final 3-minute check starts after both finish. How long does it all take?",
    20,
    "Minutes",
    "Only the slower job determines the wait. Add 3 to 17.",
  ],
};
function typed(
  kind: Card["kind"],
  [question, n, hint, explanation]: [string, number, string, string],
): Card {
  return { kind, question, answer: String(n), hint, explanation };
}
export function vary(cards: Card[], day: number) {
  if (openers[day]) {
    const [question, choices, key, advice, reason, explanation] = openers[day];
    cards[0] = {
      kind: "bag",
      question,
      choices,
      answer: choices[key],
      advice: { answer: choices[advice], reason },
      explanation,
    };
  }
  if (ticket[day]) cards[2] = typed("ticket", ticket[day]);
  if (clock[day]) cards[4] = typed("clock", clock[day]);
  return cards;
}

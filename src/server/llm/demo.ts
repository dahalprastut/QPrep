/**
 * Built-in demo book (original text written for QPrep) with hand-written concepts and questions.
 * It lets the whole app be tried offline, with no AI model configured.
 */
export const DEMO_TITLE = "A Friendly Introduction to Probability";

export const DEMO_BOOK = `# Chapter 1: Foundations of Chance

## Sample Spaces and Events

Probability begins with a random experiment: any process whose result cannot be predicted with certainty, such as rolling a die or drawing a card. The set of all possible outcomes of the experiment is called the sample space, usually written S. For one roll of a six-sided die, S = {1, 2, 3, 4, 5, 6}. For two coin flips, S = {HH, HT, TH, TT}; notice that HT and TH are different outcomes, because order matters when we list what can happen.

An event is any subset of the sample space, that is, any collection of outcomes we care about. "Rolling an even number" is the event {2, 4, 6}. An event that contains exactly one outcome is called a simple event; an event with several outcomes is a compound event. We say an event occurs when the outcome of the experiment is one of the outcomes inside it.

Two special events are worth naming. The whole sample space S is the certain event, because some outcome always happens. The empty set, which contains no outcomes, is the impossible event. Listing the sample space carefully is the first step of almost every probability problem; most beginner mistakes come from an incomplete or badly organised list of outcomes.

## The Probability Scale and Equally Likely Outcomes

A probability is a number between 0 and 1 that measures how likely an event is. A probability of 0 means the event is impossible, 1 means it is certain, and 0.5 means it is as likely to happen as not. Probabilities can be written as fractions, decimals or percentages, but they can never be negative or greater than 1.

When every outcome in the sample space is equally likely, the probability of an event A is the number of outcomes in A divided by the total number of outcomes in S: P(A) = (outcomes in A) / (outcomes in S). For a fair die, P(even) = 3/6 = 1/2. For two fair coin flips, P(exactly one head) = 2/4, because the favourable outcomes are HT and TH.

This counting rule only works when outcomes really are equally likely. "Winning the lottery or not" has two outcomes, but they are certainly not equally likely, so the probability of winning is not 1/2. The probabilities of all the simple outcomes in a sample space always add up to exactly 1. In the long run, the probability of an event is close to the fraction of times it happens when the experiment is repeated many times; this is called the relative frequency interpretation.

## The Complement Rule

The complement of an event A, written A' (or "not A"), is the set of all outcomes in the sample space that are not in A. If A is "rolling a six", then A' is "rolling anything except a six". An event and its complement never overlap, and together they cover the entire sample space, so their probabilities must add up to 1. This gives the complement rule: P(A') = 1 − P(A).

The complement rule is most useful for "at least one" problems. Finding the probability of at least one head in three coin flips directly means adding up many cases: exactly one head, exactly two, exactly three. It is much easier to notice that the complement of "at least one head" is "no heads at all", which is the single outcome TTT with probability 1/8. So P(at least one head) = 1 − 1/8 = 7/8.

A common mistake is to treat the complement of "at least one" as "exactly one" or as "all". The complement of "at least one success" is always "zero successes". Whenever a direct calculation involves many cases, ask whether the opposite event is simpler.

# Chapter 2: Combining Events

## The Addition Rule

The union of two events, written A or B, occurs when A happens, B happens, or both happen. The intersection, written A and B, occurs only when both happen together. To find the probability of a union we use the addition rule: P(A or B) = P(A) + P(B) − P(A and B).

The subtraction is needed because outcomes that belong to both events are counted twice when we add P(A) and P(B). Draw one card from a standard deck of 52. Let A be "the card is a heart" (13 cards) and B be "the card is a king" (4 cards). The king of hearts belongs to both, so P(heart or king) = 13/52 + 4/52 − 1/52 = 16/52.

Two events are mutually exclusive (or disjoint) when they cannot happen at the same time, so P(A and B) = 0. Only in that special case does the rule simplify to P(A or B) = P(A) + P(B). Rolling a 2 and rolling a 5 on one die are mutually exclusive. Being a heart and being a king are not. Forgetting to subtract the overlap is the most common error with the addition rule, and it can even produce impossible answers greater than 1.

## Conditional Probability

A conditional probability measures how likely an event is once we know that another event has happened. The probability of A given B is written P(A | B) and is defined by P(A | B) = P(A and B) / P(B), as long as P(B) is greater than 0.

Knowing that B occurred shrinks the sample space: only the outcomes inside B are still possible, and we ask what fraction of them are also in A. Roll a fair die and suppose we are told the result is even. The reduced sample space is {2, 4, 6}. The probability that the roll is greater than 3, given that it is even, is 2/3, because 4 and 6 are the favourable outcomes out of three.

The order of the condition matters a great deal: P(A | B) is generally not equal to P(B | A). The probability that a person has a cough given that they have a cold is high; the probability that they have a cold given that they have a cough is much lower, because many other things cause coughs. Confusing these two is so common that it has a name, the confusion of the inverse. Rearranging the definition gives the general multiplication rule: P(A and B) = P(B) × P(A | B).

## Independence and the Multiplication Rule

Two events are independent when knowing that one occurred does not change the probability of the other: P(A | B) = P(A). For independent events, the multiplication rule becomes especially simple: P(A and B) = P(A) × P(B). Two separate flips of a fair coin are independent, so P(two heads) = 1/2 × 1/2 = 1/4.

Events are dependent when one does affect the other. Draw two cards from a deck without replacement: the probability that the second card is an ace depends on whether the first was an ace. Here we must use the general rule: P(both aces) = 4/52 × 3/51. If the first card is put back and the deck reshuffled (drawing with replacement), the draws become independent again.

Independence is not the same as being mutually exclusive. In fact, two mutually exclusive events with positive probability are always dependent: if one happens, the other certainly did not. Another famous error is the gambler's fallacy, the belief that after a run of tails a head is "due". A fair coin has no memory; each flip is independent, so the probability of a head remains 1/2 no matter what came before.

# Chapter 3: Updating Beliefs

## The Law of Total Probability

Sometimes an event can happen through several different routes. A partition splits the sample space into cases B1, B2, ... that are mutually exclusive and together cover everything. The law of total probability says that the probability of A is the weighted sum of its conditional probabilities across the cases: P(A) = P(A | B1) × P(B1) + P(A | B2) × P(B2) + ...

Suppose a factory has two machines. Machine 1 makes 60% of all items and 2% of its items are defective. Machine 2 makes the other 40% and 5% of its items are defective. The overall probability that a randomly chosen item is defective is 0.02 × 0.60 + 0.05 × 0.40 = 0.012 + 0.020 = 0.032, or 3.2%.

A tree diagram is a helpful picture of this law: the first set of branches shows the cases with their probabilities, the second set shows the conditional probabilities, and you multiply along each path and add the paths that end in A. The typical mistake is to simply average the conditional probabilities (here, (2% + 5%) / 2 = 3.5%) without weighting each one by how likely its case is.

## Bayes' Theorem

Bayes' theorem lets us reverse a conditional probability. If we know P(B | A) but want P(A | B), the theorem says: P(A | B) = P(B | A) × P(A) / P(B). Here P(A) is called the prior probability, our belief before seeing the evidence, and P(A | B) is the posterior probability, our updated belief after seeing evidence B. The denominator P(B) is usually found with the law of total probability.

Consider a disease that affects 1% of a population. A test detects the disease 90% of the time when it is present, and gives a false positive 5% of the time when it is absent. If a person tests positive, the probability they have the disease is (0.90 × 0.01) / (0.90 × 0.01 + 0.05 × 0.99) = 0.009 / 0.0585, which is about 15%.

Most people guess close to 90%. That error is called base rate neglect: ignoring how rare the condition was to begin with. Because the disease is rare, the few true positives are outnumbered by false positives from the very large healthy group. Bayes' theorem shows how strong evidence should move a belief, and it also shows why a prior that is very small needs very strong evidence to overcome it.

## Expected Value

A random variable assigns a number to each outcome of an experiment, such as the amount won in a game. Its expected value, written E(X), is the long-run average result if the experiment were repeated a very large number of times. It is calculated by multiplying each possible value by its probability and adding the results: E(X) = x1 × p1 + x2 × p2 + ...

For one roll of a fair die, E(X) = (1 + 2 + 3 + 4 + 5 + 6) / 6 = 3.5. Notice that the expected value does not have to be a value that can actually occur; no die shows 3.5. Suppose a game costs 2 dollars to play and pays 10 dollars with probability 0.1 and nothing otherwise. The expected net gain is 10 × 0.1 − 2 = −1 dollar per play, so on average the player loses one dollar each game.

A game is called fair when the expected net gain is zero. The expected value describes the average over many repetitions, not what will happen on a single try, and it is not necessarily the most likely outcome. Decisions that are repeated many times, such as insurance pricing, are often evaluated by their expected value.
`;

type Q = [difficulty: number, stem: string, correct: string, wrong: [string, string?][] | string[], explanation: string];
export type DemoConcept = { section: string; key: string; summary: string; kind: "DECLARATIVE" | "PROCEDURAL" | "REASONING"; difficulty: number; prereqs: string[]; misconceptions: string[]; questions: Q[] };

export const DEMO_MILESTONES: Record<string, { title: string; objective: string; hook: string }> = {
  "Foundations of Chance": { title: "Foundations of Chance", objective: "By the end you can list a sample space, compute simple probabilities and use the complement shortcut.", hook: "Everything later is built from these three ideas." },
  "Combining Events": { title: "Combining Events", objective: "By the end you can find the probability of 'or', 'and' and 'given' situations without double counting.", hook: "This is where most everyday probability mistakes are made — and fixed." },
  "Updating Beliefs": { title: "Updating Beliefs", objective: "By the end you can update a belief with evidence using Bayes' theorem and weigh choices by expected value.", hook: "The tools behind medical tests, spam filters and smart bets." },
};

export const DEMO_CONCEPTS: DemoConcept[] = [
  {
    section: "Sample Spaces and Events", key: "sample-spaces", kind: "DECLARATIVE", difficulty: 1, prereqs: [],
    summary: "A sample space is the set of all possible outcomes of a random experiment; an event is any subset of it.",
    misconceptions: ["Treating HT and TH as the same outcome", "Thinking an event must be a single outcome"],
    questions: [
      [1, "What is the sample space of a random experiment?", "The set of all possible outcomes", [["The outcome that actually happened"], ["The most likely outcome"], ["The number of times the experiment is repeated"]], "The sample space S lists every outcome that could happen, not just the one that did (Chapter 1)."],
      [1, "In probability, an event is best described as…", "Any subset of the sample space", [["Exactly one outcome", "Thinking an event must be a single outcome"], ["Something that is certain to happen"], ["An experiment that is repeated"]], "An event is any collection of outcomes. One with a single outcome is a simple event; many events are compound."],
      [2, "Two coins are flipped. How many outcomes are in the sample space?", "4", [["3", "Treating HT and TH as the same outcome"], ["2"], ["8"]], "S = {HH, HT, TH, TT}. HT and TH are different outcomes because order matters, so there are 4."],
      [2, "A die is rolled once. Which of these is a compound event?", "Rolling an even number", [["Rolling a 4"], ["Rolling a 7"], ["Rolling a 1"]], "'Even' is {2, 4, 6} — several outcomes — so it is compound. Rolling a 4 is a simple event; rolling a 7 is impossible."],
      [3, "A student lists the sample space for two coin flips as {two heads, one head, no heads}. What is the main problem with using it to count probabilities?", "The three listed outcomes are not equally likely, because 'one head' covers both HT and TH", [["Nothing — it is a complete and correct list for counting"], ["It includes an impossible outcome"], ["A sample space can never have three outcomes"]], "'One head' hides two outcomes (HT, TH). The full list {HH, HT, TH, TT} has equally likely outcomes; the student's list does not."],
      [1, "Which event is called the impossible event?", "The empty set, containing no outcomes", [["The whole sample space"], ["Any simple event"], ["An event with probability 0.5"]], "The empty set has no outcomes, so it can never occur. The whole sample space is the certain event."],
    ],
  },
  {
    section: "The Probability Scale and Equally Likely Outcomes", key: "probability-scale", kind: "DECLARATIVE", difficulty: 2, prereqs: ["sample-spaces"],
    summary: "Probabilities run from 0 (impossible) to 1 (certain); with equally likely outcomes, P(A) = favourable outcomes ÷ total outcomes.",
    misconceptions: ["Assuming two outcomes always means 50/50", "Probabilities can exceed 1"],
    questions: [
      [1, "Which of these cannot be a probability?", "1.2", [["0"], ["0.37"], ["1"]], "Probabilities always lie between 0 and 1 inclusive, so 1.2 is impossible."],
      [1, "A fair six-sided die is rolled. What is P(rolling a number greater than 4)?", "1/3", [["1/2"], ["2/3"], ["1/6"]], "The favourable outcomes are 5 and 6: 2 out of 6 equally likely outcomes = 1/3."],
      [2, "Two fair coins are flipped. What is the probability of exactly one head?", "1/2", [["1/3", "Treating HT and TH as the same outcome"], ["1/4"], ["3/4"]], "Favourable outcomes are HT and TH: 2 of the 4 equally likely outcomes, so 2/4 = 1/2."],
      [2, "\"I will either win the lottery or not, so my chance is 50%.\" What is wrong with this reasoning?", "The two outcomes are not equally likely, so the counting rule does not apply", [["Nothing; two outcomes always means 1/2 each", "Assuming two outcomes always means 50/50"], ["The probabilities should add to more than 1"], ["A lottery is not a random experiment"]], "P(A) = favourable ÷ total only works when outcomes are equally likely. Winning and losing a lottery are not."],
      [3, "A spinner has outcomes Red, Blue and Green. P(Red) = 0.5 and P(Blue) = 0.3. What must P(Green) be, and why?", "0.2, because the probabilities of all outcomes add up to 1", [["0.33, because there are three outcomes", "Assuming outcomes are always equally likely"], ["0.8, because it is P(Red) + P(Blue)"], ["It cannot be determined"]], "The probabilities of all simple outcomes sum to exactly 1: 1 − 0.5 − 0.3 = 0.2."],
      [2, "According to the relative frequency interpretation, a probability of 0.25 means the event…", "happens in about a quarter of trials over many repetitions", [["happens exactly once in every four trials"], ["will happen on the fourth trial"], ["cannot happen twice in a row"]], "Probability describes the long-run fraction of times an event occurs, not a guaranteed pattern in the short run."],
    ],
  },
  {
    section: "The Complement Rule", key: "complement-rule", kind: "PROCEDURAL", difficulty: 2, prereqs: ["probability-scale"],
    summary: "An event and its complement cover everything without overlap, so P(not A) = 1 − P(A); ideal for 'at least one' problems.",
    misconceptions: ["Complement of 'at least one' is 'exactly one'", "Complement of 'at least one' is 'all'"],
    questions: [
      [1, "If P(A) = 0.35, what is P(not A)?", "0.65", [["0.35"], ["1.35"], ["0.5"]], "The complement rule: P(A') = 1 − P(A) = 1 − 0.35 = 0.65."],
      [2, "What is the complement of the event \"at least one head in three flips\"?", "No heads at all", [["Exactly one head", "Complement of 'at least one' is 'exactly one'"], ["All three are heads", "Complement of 'at least one' is 'all'"], ["At most one head"]], "The opposite of 'at least one' is 'zero'. Here that is the single outcome TTT."],
      [2, "Three fair coins are flipped. What is the probability of at least one head?", "7/8", [["1/8"], ["3/8"], ["1/2"]], "P(no heads) = P(TTT) = 1/8, so P(at least one head) = 1 − 1/8 = 7/8."],
      [3, "A fair die is rolled twice. What is the probability of getting at least one six?", "11/36", [["1/3", "Adding 1/6 + 1/6 without removing the overlap"], ["1/36"], ["25/36"]], "P(no six in two rolls) = 5/6 × 5/6 = 25/36, so P(at least one six) = 1 − 25/36 = 11/36."],
      [1, "Why do P(A) and P(not A) always add up to 1?", "A and its complement never overlap and together cover the whole sample space", [["Because all events have probability 0.5"], ["Because A and its complement are independent"], ["They only add to 1 when outcomes are equally likely"]], "Every outcome is either in A or not in A, never both, so the two probabilities account for the whole sample space."],
      [3, "When is the complement rule the smart way to solve a problem?", "When the direct calculation has many cases but the opposite event is simple", [["Only when P(A) is exactly 0.5"], ["Only when events are mutually exclusive"], ["Whenever the answer must be less than 0.5"]], "Typical example: 'at least one' has many cases (one, two, three…), while its complement 'none' is a single case."],
    ],
  },
  {
    section: "The Addition Rule", key: "addition-rule", kind: "PROCEDURAL", difficulty: 3, prereqs: ["probability-scale"],
    summary: "P(A or B) = P(A) + P(B) − P(A and B); the overlap is subtracted so it is not counted twice.",
    misconceptions: ["Forgetting to subtract the overlap", "Thinking all events are mutually exclusive"],
    questions: [
      [1, "What does it mean for two events to be mutually exclusive?", "They cannot both happen at the same time", [["One does not affect the probability of the other", "Confusing mutually exclusive with independent"], ["They have the same probability"], ["Together they cover the whole sample space"]], "Mutually exclusive (disjoint) events share no outcomes, so P(A and B) = 0."],
      [2, "One card is drawn from a standard 52-card deck. What is P(heart or king)?", "16/52", [["17/52", "Forgetting to subtract the overlap"], ["13/52"], ["4/52"]], "13/52 + 4/52 − 1/52 = 16/52. The king of hearts is in both events and must not be counted twice."],
      [2, "Why does the addition rule subtract P(A and B)?", "Outcomes in both events would otherwise be counted twice", [["Because probabilities cannot be added"], ["To make sure the answer is less than 0.5"], ["Because A and B are always independent"]], "Adding P(A) and P(B) counts the shared outcomes once in each, so one copy is removed."],
      [2, "A fair die is rolled once. What is P(rolling a 2 or a 5)?", "1/3", [["1/36"], ["1/6"], ["11/36"]], "The events are mutually exclusive, so P = 1/6 + 1/6 = 2/6 = 1/3 with nothing to subtract."],
      [3, "P(A) = 0.6, P(B) = 0.5 and P(A and B) = 0.3. What is P(A or B)?", "0.8", [["1.1", "Forgetting to subtract the overlap"], ["0.3"], ["0.5"]], "0.6 + 0.5 − 0.3 = 0.8. Simply adding gives 1.1, which is impossible for a probability."],
      [3, "In a class, 40% play football, 30% play tennis and 10% play both. What percentage play neither?", "40%", [["30%"], ["20%", "Forgetting to subtract the overlap"], ["60%"]], "P(football or tennis) = 40 + 30 − 10 = 60%, so by the complement rule 40% play neither."],
    ],
  },
  {
    section: "Conditional Probability", key: "conditional-probability", kind: "REASONING", difficulty: 3, prereqs: ["addition-rule"],
    summary: "P(A | B) = P(A and B) ÷ P(B): knowing B happened shrinks the sample space to B. P(A | B) is generally not P(B | A).",
    misconceptions: ["Confusion of the inverse: P(A|B) = P(B|A)", "Ignoring the reduced sample space"],
    questions: [
      [1, "What does P(A | B) mean?", "The probability of A given that B has happened", [["The probability that A and B both happen"], ["The probability of B given that A has happened", "Confusion of the inverse: P(A|B) = P(B|A)"], ["The probability of A divided by B"]], "The bar is read 'given'. P(A | B) asks how likely A is once we know B occurred."],
      [2, "A fair die is rolled and you are told the result is even. What is the probability it is greater than 3?", "2/3", [["1/2", "Ignoring the reduced sample space"], ["1/3"], ["1/6"]], "Given 'even', the sample space shrinks to {2, 4, 6}. Of these, 4 and 6 are greater than 3: 2/3."],
      [2, "P(A and B) = 0.2 and P(B) = 0.5. What is P(A | B)?", "0.4", [["0.1"], ["0.7"], ["2.5"]], "P(A | B) = P(A and B) ÷ P(B) = 0.2 ÷ 0.5 = 0.4."],
      [3, "Most people with a cold have a cough. Does that mean most people with a cough have a cold?", "No — P(cold | cough) can be much lower than P(cough | cold), because many things cause coughs", [["Yes — the two conditional probabilities are always equal", "Confusion of the inverse: P(A|B) = P(B|A)"], ["Yes — as long as the events are independent"], ["It depends only on how common colds are"]], "This is the 'confusion of the inverse': swapping the condition changes the question and usually the answer."],
      [3, "A family has two children and you learn that at least one is a boy. Assuming boys and girls are equally likely, what is the probability both are boys?", "1/3", [["1/2", "Ignoring the reduced sample space"], ["1/4"], ["2/3"]], "The reduced sample space is {BB, BG, GB} — three equally likely outcomes, only one of which is BB."],
      [2, "Which formula is the general multiplication rule?", "P(A and B) = P(B) × P(A | B)", [["P(A and B) = P(A) + P(B)"], ["P(A and B) = P(A | B) ÷ P(B)"], ["P(A and B) = 1 − P(A or B)"]], "Rearranging the definition P(A | B) = P(A and B) ÷ P(B) gives P(A and B) = P(B) × P(A | B)."],
    ],
  },
  {
    section: "Independence and the Multiplication Rule", key: "independence", kind: "REASONING", difficulty: 3, prereqs: ["conditional-probability"],
    summary: "Independent events do not affect each other, so P(A and B) = P(A) × P(B); without replacement, draws become dependent.",
    misconceptions: ["Gambler's fallacy", "Confusing mutually exclusive with independent"],
    questions: [
      [1, "Two events are independent when…", "knowing one occurred does not change the probability of the other", [["they cannot happen at the same time", "Confusing mutually exclusive with independent"], ["they have equal probabilities"], ["their probabilities add up to 1"]], "Independence means P(A | B) = P(A): B gives no information about A."],
      [1, "A fair coin is flipped twice. What is the probability of two heads?", "1/4", [["1/2"], ["1"], ["1/8"]], "The flips are independent: 1/2 × 1/2 = 1/4."],
      [2, "A fair coin has landed tails five times in a row. What is the probability the next flip is heads?", "1/2", [["More than 1/2, because heads is due", "Gambler's fallacy"], ["Less than 1/2, because tails is on a streak"], ["1/64"]], "Coin flips are independent; the coin has no memory. Believing heads is 'due' is the gambler's fallacy."],
      [2, "Two cards are drawn from a 52-card deck without replacement. What is the probability both are aces?", "4/52 × 3/51", [["4/52 × 4/52", "Treating draws without replacement as independent"], ["4/52 + 3/51"], ["8/52"]], "After the first ace is removed, 3 aces remain among 51 cards, so the second probability changes."],
      [3, "Events A and B are mutually exclusive, each with positive probability. Are they independent?", "No — if one happens the other cannot, so they are dependent", [["Yes — mutually exclusive means independent", "Confusing mutually exclusive with independent"], ["Yes — because P(A and B) = 0"], ["It depends on whether P(A) = P(B)"]], "Knowing A happened tells you B did not, which changes B's probability to 0. That is strong dependence."],
      [3, "What turns drawing two cards from a deck into independent events?", "Replacing the first card and reshuffling before the second draw", [["Drawing both cards at the same time"], ["Using a deck with fewer cards"], ["Nothing can make card draws independent"]], "With replacement, the deck is identical for both draws, so the first result does not affect the second."],
    ],
  },
  {
    section: "The Law of Total Probability", key: "total-probability", kind: "PROCEDURAL", difficulty: 4, prereqs: ["conditional-probability"],
    summary: "Split the sample space into cases; P(A) is the sum of P(A | case) × P(case) across all cases.",
    misconceptions: ["Averaging conditional probabilities without weighting", "Cases that overlap or do not cover everything"],
    questions: [
      [1, "What is a partition of the sample space?", "A set of cases that are mutually exclusive and together cover everything", [["Any two independent events"], ["An event and all of its outcomes"], ["Two events with the same probability"]], "A partition splits the sample space into non-overlapping cases with nothing left out."],
      [2, "Machine 1 makes 60% of items (2% defective); Machine 2 makes 40% (5% defective). What is the overall defect rate?", "3.2%", [["3.5%", "Averaging conditional probabilities without weighting"], ["7%"], ["2%"]], "0.02 × 0.60 + 0.05 × 0.40 = 0.012 + 0.020 = 0.032 = 3.2%."],
      [2, "In a tree diagram, how do you find the probability of one complete path?", "Multiply the probabilities along its branches", [["Add the probabilities along its branches"], ["Take the largest probability on the path"], ["Average the probabilities on the path"]], "Multiply along a path (case, then conditional), then add the paths that end in the event of interest."],
      [3, "Why is simply averaging 2% and 5% the wrong way to get the factory's overall defect rate?", "Each rate must be weighted by how much of the output its machine produces", [["Because percentages can never be averaged"], ["Because the machines are independent"], ["Because the defect rates must be multiplied together"]], "The law of total probability is a weighted sum. An unweighted average assumes each machine makes half the items."],
      [3, "Bag A has 3 red and 1 blue ball; Bag B has 1 red and 3 blue. A bag is chosen by a fair coin flip, then one ball is drawn. What is P(red)?", "1/2", [["3/4"], ["1/4"], ["3/8"]], "P(red) = 3/4 × 1/2 + 1/4 × 1/2 = 3/8 + 1/8 = 1/2."],
      [3, "70% of emails are normal and 30% are spam. The word 'prize' appears in 1% of normal emails and 20% of spam. What fraction of all emails contain 'prize'?", "6.7%", [["10.5%", "Averaging conditional probabilities without weighting"], ["21%"], ["6%"]], "0.01 × 0.70 + 0.20 × 0.30 = 0.007 + 0.060 = 0.067."],
    ],
  },
  {
    section: "Bayes' Theorem", key: "bayes-theorem", kind: "REASONING", difficulty: 5, prereqs: ["total-probability"],
    summary: "Bayes' theorem reverses a conditional probability: P(A | B) = P(B | A) × P(A) ÷ P(B), turning a prior into a posterior.",
    misconceptions: ["Base rate neglect", "Confusion of the inverse: P(A|B) = P(B|A)"],
    questions: [
      [1, "In Bayes' theorem, what is the prior probability?", "The belief about A before seeing the evidence", [["The belief about A after seeing the evidence"], ["The probability of the evidence"], ["The probability the test is wrong"]], "P(A) is the prior; P(A | B) — the updated belief after evidence B — is the posterior."],
      [2, "Which formula is Bayes' theorem?", "P(A | B) = P(B | A) × P(A) ÷ P(B)", [["P(A | B) = P(B | A)", "Confusion of the inverse: P(A|B) = P(B|A)"], ["P(A | B) = P(A) × P(B)"], ["P(A | B) = P(A) + P(B) − P(A and B)"]], "The theorem reverses the condition by weighting P(B | A) with the prior and dividing by the overall P(B)."],
      [3, "A disease affects 1% of people. A test is 90% sensitive with a 5% false positive rate. Someone tests positive. The chance they have the disease is closest to…", "15%", [["90%", "Base rate neglect"], ["95%", "Base rate neglect"], ["1%"]], "(0.90 × 0.01) ÷ (0.90 × 0.01 + 0.05 × 0.99) = 0.009 ÷ 0.0585 ≈ 15%."],
      [3, "Why is the answer to the disease-test problem so much lower than 90%?", "The disease is rare, so false positives from the large healthy group outnumber true positives", [["Because the test is usually wrong"], ["Because sensitivity and false positive rate cancel out"], ["Because the events are independent"]], "Ignoring the 1% base rate is called base rate neglect. A tiny prior needs very strong evidence to overcome."],
      [2, "The denominator P(B) in Bayes' theorem is usually found using…", "the law of total probability", [["the complement rule alone"], ["the gambler's fallacy"], ["the expected value"]], "P(B) = P(B | A) × P(A) + P(B | not A) × P(not A): a weighted sum over the cases."],
      [3, "Using the same test, suppose the disease affected 20% of people instead of 1%. After a positive test, the probability of disease would be…", "much higher than 15%, because the prior is larger", [["exactly the same, 15%", "Base rate neglect"], ["lower than 15%"], ["exactly 90%"]], "Posterior = (0.9 × 0.2) ÷ (0.9 × 0.2 + 0.05 × 0.8) ≈ 82%. The same evidence moves a larger prior much further."],
    ],
  },
  {
    section: "Expected Value", key: "expected-value", kind: "PROCEDURAL", difficulty: 3, prereqs: ["probability-scale"],
    summary: "Expected value is the long-run average: multiply each value by its probability and add. A fair game has expected net gain 0.",
    misconceptions: ["Expected value is the most likely outcome", "Expected value must be a possible outcome"],
    questions: [
      [1, "How is the expected value of a random variable calculated?", "Multiply each value by its probability and add the results", [["Add all the values and divide by 2"], ["Take the most likely value", "Expected value is the most likely outcome"], ["Multiply all the probabilities together"]], "E(X) = x1·p1 + x2·p2 + … — a probability-weighted average."],
      [1, "What is the expected value of one roll of a fair six-sided die?", "3.5", [["3"], ["4"], ["6"]], "(1 + 2 + 3 + 4 + 5 + 6) ÷ 6 = 3.5."],
      [2, "The expected value of a die roll is 3.5, yet a die cannot show 3.5. What does this tell us?", "Expected value is a long-run average and need not be a possible outcome", [["The calculation must be wrong", "Expected value must be a possible outcome"], ["The die is not fair"], ["3.5 should be rounded to 4"]], "Expected value describes the average over many repetitions, not a single result."],
      [2, "A game costs $2 to play and pays $10 with probability 0.1, otherwise nothing. What is the expected net gain per play?", "−$1", [["+$1"], ["$0"], ["−$2"]], "10 × 0.1 − 2 = 1 − 2 = −1: on average the player loses a dollar per game."],
      [3, "A game pays $6 with probability 1/3 and nothing otherwise. What entry price makes it a fair game?", "$2", [["$3"], ["$6"], ["$1"]], "A fair game has expected net gain 0. Expected payout = 6 × 1/3 = $2, so the price must be $2."],
      [3, "A lottery ticket has an expected value of −$0.50. Which statement is correct?", "On average, over many tickets, a buyer loses about 50 cents per ticket", [["Every ticket loses exactly 50 cents"], ["The most likely result is losing 50 cents", "Expected value is the most likely outcome"], ["Nobody can ever win"]], "Expected value is about the long-run average, not what happens on any single ticket."],
    ],
  },
];

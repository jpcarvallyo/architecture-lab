/** Copy for the backpressure lesson. Screens show where each piece goes. */
export const BACKPRESSURE = {
  conceptId: "backpressure",
  scenarioId: "document-processing",
  predict: {
    heading: "Work arrives faster than it gets done. What happens to the wait?",
    setup: "400 jobs arrive every second. Three workers finish 120 between them. The queue takes everything it is given.",
    task: "Draw your guess on the chart: how long does a new job wait, over the next minute?",
  },
  watch: {
    running: "Watch the queue.",
    guessedLow: "It gets much worse than that.",
    /** Used when the guess ends at 105 s or more. */
    guessedClose: "You called it. The wait passes two minutes.",
    why: "Every second, 280 more jobs join than leave. That gap never closes on its own. The queue holds work; it doesn’t do any.",
  },
  fix: {
    heading: "Keep every accepted job’s wait to 2 seconds or less.",
    task: "There are two different ways to do it. Find both, and notice what each one costs.",
    found: { limit: "Found: limit the queue. Costs you refused jobs.", workers: "Found: add workers. Costs you idle capacity." },
    notFound: "One way not found yet",
  },
  explain: {
    heading: "A teammate says, “Just make the queue bigger.” What do you tell them?",
    task: "Write it the way you’d say it out loud. Your own words are the part that sticks, so there’s nothing to copy from here.",
    check: "Be honest with the checklist. Only you see it, and anything you leave unticked comes back first.",
    minimumLength: 40,
  },
  /** Each idea has its own review question, so a missed idea can come back first. */
  ideas: [
    {
      id: "piles-up",
      text: "Jobs arrive faster than they’re finished, so the extra work piles up.",
      review: { question: "90 orders arrive a minute and the kitchen finishes 60. After 10 minutes, how many are waiting, and what has to change for that to stop?", answer: "300. It grows by 30 a minute until orders slow down, the kitchen gets faster, or you stop accepting some." },
    },
    {
      id: "bigger-is-longer",
      text: "A bigger queue fills up too. It makes the wait longer without finishing more.",
      review: { question: "A team doubles the queue size during an overload, and the errors stop. What got worse?", answer: "The wait. Nothing finishes sooner, so once the bigger queue fills, every job in it waits twice as long and the errors return." },
    },
    {
      id: "limit-sets-wait",
      text: "The limit sets the longest wait: limit ÷ jobs finished per second.",
      review: { question: "Workers finish 50 jobs a second and nobody should wait more than 4 seconds. How big is the queue, and what happens to the next job after that?", answer: "4 s × 50/s = 200 jobs. The 201st is refused or told to slow down, because it would wait longer than you promised." },
    },
    {
      id: "tell-the-sender",
      text: "When it’s full, someone has to be refused or slowed down, and they need to know.",
      review: { question: "Your queue is full and starts refusing jobs. Clients retry immediately. What happens to the traffic, and what should you tell them?", answer: "It multiplies, because every refusal becomes another attempt. Tell clients to wait before retrying, spread those waits out, and cap how many times they try." },
    },
  ],
  apply: {
    heading: "Same idea, different place. Can you still spot it?",
    setup: "An agent reads support tickets and calls a model API capped at 50 calls a minute. Tickets arrive at 80 a minute. It keeps pending tickets in memory and retries failed calls immediately.",
    question: "Which change would you make first?",
    options: [
      { text: "Put pending tickets in a durable queue so none are lost", correct: false, reply: "That protects tickets from a crash, and it’s worth doing. But 80 still arrive and 50 still finish, so the queue grows by 30 every minute." },
      { text: "Cap the pending list, pause intake when it’s full, and back off on retries", correct: true, reply: "Yes. The cap keeps the wait bounded, pausing intake tells the source to slow down, and backing off stops retries from using up the 50 calls." },
      { text: "Run a second agent on the same API key", correct: false, reply: "Both agents share the same 50 calls a minute. More workers only help when workers are the limit, and here the API is." },
    ],
  },
} as const;

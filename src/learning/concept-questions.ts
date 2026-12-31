/** Library questions. Track and order come from src/concepts/library.ts; look those up by id. */
export const CONCEPT_QUESTIONS: Array<{ id: string; question: string }> = [
  { id: "backpressure", question: "The queue keeps growing. Do you make it bigger?" },
  { id: "idempotency", question: "The payment call timed out. Is it safe to send again?" },
  { id: "consistency", question: "Which reads must see the latest write?" },
  { id: "availability", question: "One machine dies. How long until anyone notices?" },
  { id: "sharding", question: "One customer is 40% of your traffic. Where do they go?" },
  { id: "replication", question: "You saved it, refreshed, and it’s gone. Why?" },
  { id: "caching", question: "The cache just died. What happens to the database?" },
  { id: "isolation", question: "One tenant uploads a million files. Who else waits?" },
  { id: "observability", question: "It’s slow. What do you look at first?" },
  { id: "durable-execution", question: "The server restarts at step 6 of 9. Now what?" },
  { id: "context-management", question: "The window is full. What do you throw out?" },
  { id: "semantic-retrieval", question: "You have 2,000 tools. Which ten does it see?" },
  { id: "tool-authorization", question: "The agent knows how to send the email. May it?" },
  { id: "evaluation-loops", question: "Who checks the model that checks the model?" },
  { id: "react-rendering", question: "Typing lags. Is it the render or the commit?" },
  { id: "state-subscriptions", question: "One row changed. Why did all of them redraw?" },
  { id: "streaming", question: "400 events a second. How often should you paint?" },
  { id: "browser-performance", question: "Scrolling stutters. What is blocking it?" },
];

export function questionFor(id: string): string | undefined {
  return CONCEPT_QUESTIONS.find((item) => item.id === id)?.question;
}

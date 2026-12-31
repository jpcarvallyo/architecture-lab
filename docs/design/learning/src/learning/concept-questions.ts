export type LearningTrack = "Distributed systems" | "Agentic AI" | "Frontend";

/** Library order and the question that stands in for each concept. Ids match src/concepts/library.ts. */
export const CONCEPT_QUESTIONS: Array<{ id: string; track: LearningTrack; question: string }> = [
  { id: "backpressure", track: "Distributed systems", question: "The queue keeps growing. Do you make it bigger?" },
  { id: "idempotency", track: "Distributed systems", question: "The payment call timed out. Is it safe to send again?" },
  { id: "caching", track: "Distributed systems", question: "The cache just died. What happens to the database?" },
  { id: "replication", track: "Distributed systems", question: "You saved it, refreshed, and it’s gone. Why?" },
  { id: "consistency", track: "Distributed systems", question: "Which reads must see the latest write?" },
  { id: "availability", track: "Distributed systems", question: "One machine dies. How long until anyone notices?" },
  { id: "sharding", track: "Distributed systems", question: "One customer is 40% of your traffic. Where do they go?" },
  { id: "isolation", track: "Distributed systems", question: "One tenant uploads a million files. Who else waits?" },
  { id: "observability", track: "Distributed systems", question: "It’s slow. What do you look at first?" },
  { id: "durable-execution", track: "Distributed systems", question: "The server restarts at step 6 of 9. Now what?" },
  { id: "tool-authorization", track: "Agentic AI", question: "The agent knows how to send the email. May it?" },
  { id: "context-management", track: "Agentic AI", question: "The window is full. What do you throw out?" },
  { id: "semantic-retrieval", track: "Agentic AI", question: "You have 2,000 tools. Which ten does it see?" },
  { id: "evaluation-loops", track: "Agentic AI", question: "Who checks the model that checks the model?" },
  { id: "state-subscriptions", track: "Frontend", question: "One row changed. Why did all of them redraw?" },
  { id: "streaming", track: "Frontend", question: "400 events a second. How often should you paint?" },
  { id: "react-rendering", track: "Frontend", question: "Typing lags. Is it the render or the commit?" },
  { id: "browser-performance", track: "Frontend", question: "Scrolling stutters. What is blocking it?" },
];

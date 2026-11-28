/** "Docker and AWS" → ["Docker", "AWS"]. Empty when the name reads as a single topic. */
export function splitTopics(name: string): string[] {
  const parts = name.split(/\s*(?:,|;|&|\+|\/|\band\b|\bvs\.?(?=\s))\s*/i).map((x) => x.trim()).filter((x) => x.length >= 2);
  return parts.length >= 2 && parts.length <= 6 ? parts : [];
}

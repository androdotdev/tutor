import raw from "./demo-course.json";

export interface CourseModule {
  id: string;
  title: string;
  readme: string;
  exercise: string;
  tests: string;
}

export const modules: CourseModule[] = raw as CourseModule[];

export function findModule(id: string): CourseModule | undefined {
  return modules.find((m) => m.id === id);
}

/** Inline code terms from the lesson notes bias Saaras codemix recognition. */
export function extractKeyterms(markdown: string): string[] {
  const found = new Set<string>();
  for (const match of markdown.matchAll(/`([^`\n]{2,40})`/g)) {
    const term = match[1].trim();
    if (/^[A-Za-z_$][\w$.()]*$/.test(term)) found.add(term);
  }
  return [...found].slice(0, 25);
}

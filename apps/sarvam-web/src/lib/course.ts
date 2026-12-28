import raw from "../generated/demo-course.json";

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

import {expect,test} from "bun:test";
import {renderMarkdown} from "../src/lib/markdown";

test("highlight only trusted token markup",()=>{
  const html = renderMarkdown('~~~js\nconst msg = "<img src=x>";\n~~~');
  expect(html).toContain("tok-keyword");
  expect(html).toContain("&lt;img src=x&gt;");
  expect(html).not.toContain("<img");
  expect(renderMarkdown('~~~bash\necho "hi"\n~~~')).toContain("tok-string");
  expect(renderMarkdown('~~~text\n<b>\n~~~')).toContain("&lt;b&gt;");
});

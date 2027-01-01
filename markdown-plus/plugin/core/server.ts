import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveTitles } from "./links/reader.ts";
import { request as githubRequest } from "./links-github/resource.ts";
import { Titles as GitHubTitles } from "./links-github/titles.ts";
import { request as feishuRequest } from "./links-feishu/resource.ts";
import { Titles as FeishuTitles } from "./links-feishu/titles.ts";

export default defineFacet((host) => {
	serveTitles(host, GitHubTitles, "github", githubRequest);
	serveTitles(host, FeishuTitles, "feishu", feishuRequest);
});

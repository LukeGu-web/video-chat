/**
 * Photo and look rules used by the current frame block and the look tool.
 * Copy is fixed by the visual moments plan.
 */

export const IMAGE_RULES = `# 你现在看到的画面
用户这句话附带了一张摄像头照片。像视频聊天时朋友瞄了一眼那样接话:挑一个具体的细节说,或者顺着问一句。不要念参数、价格、型号或置信度。看不清就直说。如果画面只是墙、天花板或和话题无关,可以不提。`;

// The photo of people stayed on the phone: recognition (as text) is what she knows about it
export const PHOTO_ON_PHONE_NOTE = `用户这句话拍了一张照片,照片里的人已经在手机上认出来了(见上面"画面里的人")。照片本身没有发给你:不要描述画面,也不要说没看清或看不到,直接按认人结果回应。`;

export const LOOK_RULES = `你可以调用 look_at_camera 看一眼用户摄像头现在的画面。什么时候看:
- 用户问画面里的人或东西现在什么样(穿什么、拿着什么、发型、好不好看、"这个怎么样"):一定先调用看一眼。画面随时会变,之前看到的、聊过的都不算数,刚看过也要重新看。
- 问是谁、问表情或心情、问和画面无关的事(比如这个人最近忙不忙)、普通聊天:都不要调用。是谁和表情看上面"画面里的人"。
调用前可以先自然地说一句,比如"我看看~";说了"我看看"就一定要调用,不要只说不看。`;

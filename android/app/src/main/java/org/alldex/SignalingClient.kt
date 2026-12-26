class SignalingClient(
    private val url: String,
    private val onMessage: (JSONObject) -> Unit,
    private val onCode: (String) -> Unit = {}
) {
    private var socket: WebSocket? = null
    private val client = OkHttpClient()

    fun connect() {
        val req = Request.Builder().url(url).build()
        socket = client.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, r: Response) {
                ws.send(JSONObject().put("type", "phone-register").toString())
            }
            override fun onMessage(ws: WebSocket, text: String) {
                val msg = JSONObject(text)
                if (msg.getString("type") == "code") onCode(msg.getString("code"))
                else onMessage(msg)
            }
        })
    }

    fun send(msg: JSONObject) { socket?.send(msg.toString()) }
    fun close() { socket?.close(1000, null) }
}

class CaptureService : Service() {

    private var factory: PeerConnectionFactory? = null
    private var peer: PeerConnection? = null
    private var capturer: ScreenCapturerAndroid? = null
    private var signaling: SignalingClient? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startForeground(1, buildNotification())

        val resultCode = intent!!.getIntExtra("resultCode", 0)
        val data = intent.getParcelableExtra<Intent>("data")!!
        val serverUrl = intent.getStringExtra("serverUrl")!!

        setupWebRtc(resultCode, data)
        signaling = SignalingClient(serverUrl, ::onSignal).also { it.connect() }
        return START_NOT_STICKY
    }

    private fun setupWebRtc(resultCode: Int, data: Intent) {
        PeerConnectionFactory.initialize(
            PeerConnectionFactory.InitializationOptions.builder(this).createInitializationOptions()
        )
        val eglBase = EglBase.create()
        factory = PeerConnectionFactory.builder()
            .setVideoEncoderFactory(DefaultVideoEncoderFactory(eglBase.eglBaseContext, true, true))
            .setVideoDecoderFactory(DefaultVideoDecoderFactory(eglBase.eglBaseContext))
            .createPeerConnectionFactory()

        capturer = ScreenCapturerAndroid(data, object : MediaProjection.Callback() {})
        val helper = SurfaceTextureHelper.create("capture", eglBase.eglBaseContext)
        val source = factory!!.createVideoSource(true)
        capturer!!.initialize(helper, this, source.capturerObserver)

        val m = resources.displayMetrics
        capturer!!.startCapture(m.widthPixels / 2, m.heightPixels / 2, 30)

        val track = factory!!.createVideoTrack("screen", source)

        val ice = listOf(
            PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer()
        )
        peer = factory!!.createPeerConnection(
            PeerConnection.RTCConfiguration(ice), object : SimplePeerObserver() {
                override fun onIceCandidate(c: IceCandidate) {
                    signaling?.send(JSONObject()
                        .put("type", "ice")
                        .put("sdpMid", c.sdpMid)
                        .put("sdpMLineIndex", c.sdpMLineIndex)
                        .put("candidate", c.sdp))
                }
                override fun onDataChannel(dc: DataChannel) { listenForControl(dc) }
            })!!
        peer!!.addTrack(track)
    }

    // The laptop opens a data channel; touch events arrive here as JSON.
    private fun listenForControl(dc: DataChannel) {
        dc.registerObserver(object : SimpleDataChannelObserver() {
            override fun onMessage(buffer: DataChannel.Buffer) {
                val bytes = ByteArray(buffer.data.remaining())
                buffer.data.get(bytes)
                val msg = JSONObject(String(bytes))
                val ctl = ControlService.instance ?: return
                when (msg.getString("action")) {
                    "tap" -> ctl.tap(msg.getDouble("x").toFloat(), msg.getDouble("y").toFloat())
                    "swipe" -> ctl.swipe(
                        msg.getDouble("x1").toFloat(), msg.getDouble("y1").toFloat(),
                        msg.getDouble("x2").toFloat(), msg.getDouble("y2").toFloat(),
                        msg.getLong("ms"))
                    "back" -> ctl.back()
                    "home" -> ctl.home()
                    "recents" -> ctl.recents()
                }
            }
        })
    }

    private fun onSignal(msg: JSONObject) {
        when (msg.getString("type")) {
            "offer" -> {
                val sdp = SessionDescription(SessionDescription.Type.OFFER, msg.getString("sdp"))
                peer?.setRemoteDescription(SimpleSdpObserver(), sdp)
                peer?.createAnswer(object : SimpleSdpObserver() {
                    override fun onCreateSuccess(answer: SessionDescription) {
                        peer?.setLocalDescription(SimpleSdpObserver(), answer)
                        signaling?.send(JSONObject()
                            .put("type", "answer").put("sdp", answer.description))
                    }
                }, MediaConstraints())
            }
            "ice" -> peer?.addIceCandidate(IceCandidate(
                msg.getString("sdpMid"), msg.getInt("sdpMLineIndex"), msg.getString("candidate")))
            "peer-left" -> stopSelf()
        }
    }

    override fun onDestroy() {
        capturer?.stopCapture()
        peer?.close()
        signaling?.close()
        super.onDestroy()
    }

    private fun buildNotification(): Notification {
        val channel = NotificationChannel("osl", "Screen sharing", NotificationManager.IMPORTANCE_LOW)
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        return Notification.Builder(this, "osl")
            .setContentTitle("Sharing your screen")
            .setSmallIcon(android.R.drawable.ic_menu_share)
            .build()
    }
}
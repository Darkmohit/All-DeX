class MainActivity : AppCompatActivity() {

    private lateinit var codeView: TextView
    private val projectionLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == RESULT_OK) {
            val i = Intent(this, CaptureService::class.java)
                .putExtra("resultCode", result.resultCode)
                .putExtra("data", result.data)
                .putExtra("serverUrl", SERVER_URL)
            startForegroundService(i)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        codeView = TextView(this).apply { textSize = 40f; gravity = Gravity.CENTER }
        setContentView(codeView)

        // Ask for the code first, so the user can read it out before sharing.
        SignalingClient(SERVER_URL, {}, { code ->
            runOnUiThread { codeView.text = code.chunked(4).joinToString(" ") }
        }).connect()

        val mpm = getSystemService(MediaProjectionManager::class.java)
        projectionLauncher.launch(mpm.createScreenCaptureIntent())
    }

    companion object {
        const val SERVER_URL = "wss://your-server.example.com"
    }
}